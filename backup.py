#!/usr/bin/env python3
"""Create and verify snapshots of the prompt library database and its images."""

import argparse
from contextlib import closing, contextmanager
from datetime import datetime, timezone
import fcntl
import hashlib
import os
from pathlib import Path
import re
import shutil
import sqlite3
import stat
import subprocess
import sys
from tempfile import TemporaryDirectory
from time import monotonic


SNAPSHOT_NAME = re.compile(r"prompt-library-\d{8}T\d{12}Z")
STAGING_NAME = re.compile(r"\.staging-[a-z0-9_]{8}")
IMAGE_NAME = re.compile(r"[a-f0-9]{64}")
DATABASE_NAME = "library.sqlite3"
DATABASE_TABLES = {"entries", "entry_versions", "images"}
BACKUP_TIMEOUT = 90
COPY_CHUNK_BYTES = 1024 * 1024
MIN_FREE_BYTES = 2 * 1024**3


def private_directory(path):
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    info = path.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.geteuid() or info.st_mode & 0o077:
        raise ValueError("快照目录须归运行用户所有，且仅允许该用户访问。")


def read_only(database, *, immutable=False):
    mode = "&immutable=1" if immutable else ""
    return sqlite3.connect(database.resolve(strict=True).as_uri() + "?mode=ro" + mode, uri=True)


def verify_database(database):
    with database.open("rb") as file:
        header = file.read(100)
    if len(header) != 100 or not header.startswith(b"SQLite format 3\x00") or header[18:20] != b"\x01\x01":
        raise ValueError("请提供独立的 SQLite 快照文件。")
    with closing(read_only(database, immutable=True)) as connection:
        if connection.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
            raise ValueError("SQLite 快照 quick_check 未通过。")
        tables = {name for name, in connection.execute("SELECT name FROM sqlite_schema WHERE type = 'table'")}
        if not DATABASE_TABLES.issubset(tables):
            raise ValueError("快照缺少提示词库数据表。")
        if connection.execute("PRAGMA foreign_key_check").fetchone() is not None:
            raise ValueError("快照的图片或版本关联不完整。")
        columns = {column[1] for column in connection.execute("PRAGMA table_info(images)")}
        if "size_bytes" not in columns:
            return []
        images = connection.execute("SELECT id, size_bytes FROM images WHERE length(data) = 0").fetchall()
        if any(
            not isinstance(image_id, str) or not IMAGE_NAME.fullmatch(image_id)
            or not isinstance(size, int) or size <= 0
            for image_id, size in images
        ):
            raise ValueError("快照的图片索引无效。")
        return images


def adjacent_path(database, suffix):
    return database.with_name(database.name + suffix)


def check_image(path, image_id, size, target=None):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as source:
        info = os.fstat(source.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_size != size:
            raise ValueError(f"图片长度不符：{image_id}")
        checksum = hashlib.sha256()
        while chunk := source.read(COPY_CHUNK_BYTES):
            checksum.update(chunk)
            if target is not None:
                target.write(chunk)
        if checksum.hexdigest() != image_id:
            raise ValueError(f"图片校验失败：{image_id}")


def verify_snapshot(path):
    database = path / DATABASE_NAME if path.is_dir() else path
    images = verify_database(database)
    media = adjacent_path(database, ".images")
    for image_id, size in images:
        check_image(media / image_id, image_id, size)


def copy_database(source, destination):
    if not source.is_file():
        raise ValueError("找不到源数据库。")
    if source.stat().st_uid != os.geteuid():
        raise ValueError("请使用数据库属主运行在线备份，避免生成属主错误的 WAL 辅助文件。")
    deadline = monotonic() + BACKUP_TIMEOUT

    def check_deadline(_status, _remaining, _total):
        if monotonic() > deadline:
            raise TimeoutError("SQLite 在线备份超时。")

    with closing(read_only(source)) as reader, closing(sqlite3.connect(destination)) as writer:
        reader.backup(writer, pages=256, progress=check_deadline, sleep=0.1)
        if writer.execute("PRAGMA journal_mode=DELETE").fetchone() != ("delete",):
            raise ValueError("无法生成无需 WAL 文件的独立快照。")


def stream_database(source, target):
    # The container runs this command as the same UID that opens the live SQLite database.
    with TemporaryDirectory(prefix="prompt-library-backup-") as temporary:
        database = Path(temporary) / "snapshot.sqlite3"
        copy_database(source, database)
        verify_database(database)
        with database.open("rb") as file:
            shutil.copyfileobj(file, target)


def sync_directory(directory):
    fd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


@contextmanager
def media_read_lock(database):
    try:
        fd = os.open(adjacent_path(database, ".media.lock"), os.O_RDONLY | os.O_NOFOLLOW)
    except FileNotFoundError:
        # Before the migration, a separate image directory and its lock do not exist.
        yield False
        return
    with os.fdopen(fd, "rb") as lock:
        fcntl.flock(lock, fcntl.LOCK_SH)
        yield True


def copy_compose_database(compose, target):
    compose = compose.resolve(strict=True)
    command = [
        "docker", "compose", "--project-directory", str(compose.parent), "-f", str(compose),
        "exec", "-T", "prompt-library", "python", "-I", "-",
        "stream", f"/data/{DATABASE_NAME}",
    ]
    with target.open("xb") as output:
        subprocess.run(command, input=Path(__file__).read_bytes(), stdout=output,
                       check=True, timeout=BACKUP_TIMEOUT + 30)


def backup_images(images, media, staging, pool):
    snapshots_media = staging / (DATABASE_NAME + ".images")
    snapshots_media.mkdir()
    staged_image = staging / ".image"
    for image_id, size in images:
        source = media / image_id
        pooled = pool / image_id
        info = source.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_size != size:
            raise ValueError(f"源图片长度不符：{image_id}")
        try:
            check_image(pooled, image_id, size)
        except (FileNotFoundError, ValueError):
            if shutil.disk_usage(pool).free - size < MIN_FREE_BYTES:
                raise ValueError("备份磁盘空间不足，已保留已有快照。")
            # Never hard-link live files to the backup. Repairing a pool file replaces
            # its directory entry and leaves all earlier snapshots untouched.
            with staged_image.open("xb") as target:
                check_image(source, image_id, size, target)
                target.flush()
                os.fsync(target.fileno())
            os.replace(staged_image, pooled)
        os.link(pooled, snapshots_media / image_id)
    sync_directory(pool)
    sync_directory(snapshots_media)


def prune_pool(pool):
    changed = False
    for path in pool.iterdir():
        info = path.lstat()
        if IMAGE_NAME.fullmatch(path.name) and stat.S_ISREG(info.st_mode) and info.st_nlink == 1:
            path.unlink()
            changed = True
    if changed:
        sync_directory(pool)


def prune_snapshots(output, destination, keep):
    previous = sorted(
        path for path in output.iterdir()
        if path != destination and not path.is_symlink() and (
            (SNAPSHOT_NAME.fullmatch(path.name) and path.is_dir())
            or (path.suffix == ".sqlite3" and SNAPSHOT_NAME.fullmatch(path.stem) and path.is_file())
        )
    )
    # Retain the just-published copy even if the system clock moved backward.
    for path in previous[:max(0, len(previous) - keep + 1)]:
        if path.is_dir():
            shutil.rmtree(path)
        else:
            path.unlink()
    sync_directory(output)


def snapshot(args):
    output = args.output
    source = args.source or args.database
    media = args.media_dir or adjacent_path(source, ".images")
    private_directory(output)
    fd = os.open(output / ".backup.lock", os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "a+b") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        # An interrupted run may leave unpublished media links in a staging directory.
        for path in output.iterdir():
            if STAGING_NAME.fullmatch(path.name) and not path.is_symlink() and path.is_dir():
                shutil.rmtree(path)
        pool = output / ".media-pool"
        private_directory(pool)
        prune_pool(pool)
        with TemporaryDirectory(prefix=".staging-", dir=output) as temporary:
            staging = Path(temporary)
            staged_database = staging / DATABASE_NAME
            with media_read_lock(source) as locked:
                if args.compose:
                    copy_compose_database(args.compose, staged_database)
                else:
                    copy_database(source, staged_database)
                with staged_database.open("rb") as file:
                    os.fsync(file.fileno())
                images = verify_database(staged_database)
                if images and not locked:
                    raise ValueError("找不到原图锁文件，请检查源数据库挂载路径后重试。")
                backup_images(images, media, staging, pool)

            sync_directory(staging)
            stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
            destination = output / f"prompt-library-{stamp}"
            if destination.exists():
                raise FileExistsError(f"快照已存在：{destination}")
            staging.rename(destination)
        sync_directory(output)
        prune_snapshots(output, destination, args.keep)
        prune_pool(pool)
        print(destination)


def main(argv=None):
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="action", required=True)
    create = actions.add_parser("create", help="publish an online database and image snapshot")
    source = create.add_mutually_exclusive_group(required=True)
    source.add_argument("--compose", type=Path, help="use the running application container's database UID")
    source.add_argument("--source", type=Path, help="snapshot a local database owned by this user")
    create.add_argument("--database", type=Path, help="host path to the mounted database for --compose")
    create.add_argument("--media-dir", type=Path, help="host path to images (defaults to DATABASE.images)")
    create.add_argument("--output", required=True, type=Path)
    create.add_argument("--keep", type=int, default=14)
    verify = actions.add_parser("verify", help="verify a snapshot directory or an older SQLite snapshot")
    verify.add_argument("snapshot", type=Path)
    stream = actions.add_parser("stream", help="write a verified SQLite snapshot to stdout")
    stream.add_argument("database", type=Path)
    args = parser.parse_args(argv)

    try:
        if args.action == "create":
            if args.keep < 1:
                parser.error("--keep 必须大于或等于 1")
            if args.compose and args.database is None:
                parser.error("--compose 需要同时指定 --database 为宿主机数据库路径")
            if args.source and args.database is not None:
                parser.error("--database 只与 --compose 一起使用")
            snapshot(args)
        elif args.action == "verify":
            verify_snapshot(args.snapshot)
            print("提示词库快照校验通过。")
        else:
            stream_database(args.database, sys.stdout.buffer)
    except (OSError, ValueError, sqlite3.Error, subprocess.SubprocessError) as error:
        print(f"提示词库备份失败：{error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
