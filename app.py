from __future__ import annotations

import asyncio
import base64
import binascii
import errno
import fcntl
import hashlib
import io
import json
import logging
import os
import re
import shutil
import sqlite3
from collections import Counter
from contextlib import asynccontextmanager, closing, contextmanager, nullcontext, suppress
from datetime import datetime, timezone
from pathlib import Path
from tempfile import NamedTemporaryFile, TemporaryFile
from threading import BoundedSemaphore, Lock
from typing import Annotated, Literal
from uuid import uuid4

from fastapi import FastAPI, HTTPException, Query, Request, Response
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from PIL import Image, ImageOps, UnidentifiedImageError
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from starlette.concurrency import run_in_threadpool

from auth import LibraryAccess, LibrarySession
from media import (
    MAX_IMAGE_BYTES, MAX_SOURCE_BYTES, MIN_IMAGE_DISK_FREE_BYTES, UPLOAD_ID_PATTERN,
    ImageProcessor, PreparedUploads, ProcessedImage,
)

ROOT = Path(__file__).resolve().parent
LOG = logging.getLogger(__name__)
MAX_IMAGE_PIXELS = 24_000_000
THUMBNAIL_EDGE = 480
MAX_IMAGES_PER_ENTRY = 8
MAX_MODEL_LENGTH = 120
MAX_IMAGE_STORAGE_BYTES = 5 * 1024**3
MAX_TEXT_STORAGE_BYTES = 8 * 1024 * 1024
MAX_TITLE_LENGTH = 200
MAX_ENTRIES = 2_000
IMAGE_BASE64_LENGTH = 4 * ((MAX_IMAGE_BYTES + 2) // 3)
IMAGE_FORMATS = {
    "image/png": "PNG",
    "image/jpeg": "JPEG",
    "image/webp": "WEBP",
    "image/gif": "GIF",
}
THUMBNAIL_MIME_TYPE = "image/webp"
THUMBNAIL_WORKERS = BoundedSemaphore(2)
THUMBNAIL_LOCKS = tuple(Lock() for _ in range(32))
IMAGE_ERRORS = (binascii.Error, UnidentifiedImageError, OSError, ValueError, SyntaxError, Image.DecompressionBombError)
EntryType = Literal["prompt", "skill", "mcp"]
ImageMime = Literal["image/png", "image/jpeg", "image/webp", "image/gif"]
Revision = Annotated[int, Field(strict=True, ge=1)]
EntryId = Annotated[str, Field(pattern=r"^[A-Za-z0-9_-]{1,100}$")]
IMAGE_ID_PATTERN = re.compile(r"^[a-f0-9]{64}$")
ImageId = Annotated[str, Field(pattern=IMAGE_ID_PATTERN.pattern)]
UploadId = Annotated[str, Field(pattern=UPLOAD_ID_PATTERN.pattern)]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ImageInput(Input):
    mime_type: ImageMime
    data_base64: str = Field(min_length=4, max_length=IMAGE_BASE64_LENGTH)


class ImageModel(Input):
    model: str | None = Field(default=None, max_length=MAX_MODEL_LENGTH)

    @field_validator("model")
    @classmethod
    def clean_model(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        if not value:
            raise ValueError("请输入示例图的模型。")
        return value


class ImageReference(ImageModel):
    image_id: ImageId


class ImageMutation(ImageModel):
    image_id: ImageId | None = None
    upload_id: UploadId | None = None
    image: ImageInput | None = None

    @model_validator(mode="after")
    def check_source(self):
        if sum(source is not None for source in (self.image_id, self.upload_id, self.image)) != 1:
            raise ValueError("每张示例图须指定已有图片或上传新图片。")
        if self.image_id is None and self.model is None:
            raise ValueError("请输入新示例图的模型。")
        return self


def clean_tag(value: str) -> str:
    label = value.strip().removeprefix("#").strip()
    if len(label) > 40:
        raise ValueError("标签最多 40 个字符。")
    return label


class EntryFields(Input):
    type: EntryType
    title: str = Field(min_length=1, max_length=MAX_TITLE_LENGTH)
    purpose: str = Field(default="", max_length=4_000)
    body: str = Field(min_length=1, max_length=65_536)
    tags: list[str] = Field(default_factory=list, max_length=32)
    text_to_image: bool = False

    @field_validator("title")
    @classmethod
    def clean_title(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("标题不能为空。")
        return value.strip()

    @field_validator("body")
    @classmethod
    def check_body(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("提示词不能为空。")
        return value

    @field_validator("tags")
    @classmethod
    def clean_tags(cls, values: list[str]) -> list[str]:
        tags = {}
        for value in values:
            label = clean_tag(value)
            if label:
                tags.setdefault(label.casefold(), label)
        return list(tags.values())

    @model_validator(mode="after")
    def check_entry_type(self):
        if self.text_to_image and self.type != "prompt":
            raise ValueError("只有 Prompt 可以标记为文生图。")
        return self


class EntryInput(EntryFields):
    image: ImageInput | None = None
    images: list[ImageMutation] = Field(default_factory=list, max_length=MAX_IMAGES_PER_ENTRY)

    @model_validator(mode="after")
    def check_image_type(self):
        if self.model_fields_set.issuperset({"image", "images"}):
            raise ValueError("一次保存只能指定一种示例图格式。")
        if (self.image is not None or self.images) and not self.text_to_image:
            raise ValueError("只有文生图 Prompt 可以保存示例图片。")
        return self


class UpdateInput(EntryInput):
    revision: Revision


class RevisionInput(Input):
    revision: Revision


class PinInput(Input):
    pinned: bool = Field(strict=True)


class RenameTagInput(Input):
    from_tag: str
    to_tag: str

    @field_validator("from_tag", "to_tag")
    @classmethod
    def check_tag(cls, value: str) -> str:
        label = clean_tag(value)
        if not label:
            raise ValueError("标签不能为空。")
        return label


def timestamp() -> str:
    return datetime.now(timezone.utc).isoformat()


def encode_thumbnail(image: Image.Image) -> bytes:
    with THUMBNAIL_WORKERS:
        image.seek(0)
        if image.width * image.height > MAX_IMAGE_PIXELS:
            raise HTTPException(413, "示例图片像素数须在 2400 万以内。")
        has_alpha = "A" in image.getbands() or "transparency" in image.info
        mode = "RGBA" if has_alpha else "RGB"
        if image.mode in {"1", "P", "PA"} or ("transparency" in image.info and "A" not in image.getbands()):
            image = image.convert(mode)
        image.thumbnail((THUMBNAIL_EDGE, THUMBNAIL_EDGE), Image.Resampling.LANCZOS, reducing_gap=2)
        ImageOps.exif_transpose(image, in_place=True)
        if image.mode != mode:
            image = image.convert(mode)
        output = io.BytesIO()
        image.save(output, format="WEBP", quality=76, method=3)
        return output.getvalue()


def process_legacy_upload(processor: ImageProcessor, upload: ImageInput) -> ProcessedImage:
    try:
        data = base64.b64decode(upload.data_base64, validate=True)
    except (binascii.Error, ValueError) as error:
        raise HTTPException(422, "示例图片无效或格式不匹配。") from error
    if not data or len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(413, "示例图片大小须在 5 MiB 以内。")
    with processor.reserve():
        return processor.process(io.BytesIO(data), len(data), upload.mime_type)


SCHEMA = """
CREATE TABLE IF NOT EXISTS entries (
    id TEXT PRIMARY KEY,
    revision INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    deleted_at TEXT,
    pinned_at TEXT
);

CREATE TABLE IF NOT EXISTS images (
    id TEXT PRIMARY KEY,
    mime_type TEXT NOT NULL,
    data BLOB NOT NULL,
    size_bytes INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS image_thumbnails (
    image_id TEXT PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE,
    data BLOB NOT NULL
);

CREATE TABLE IF NOT EXISTS entry_versions (
    entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('prompt', 'skill', 'mcp')),
    title TEXT NOT NULL,
    purpose TEXT NOT NULL,
    body TEXT NOT NULL,
    tags TEXT NOT NULL,
    text_to_image INTEGER NOT NULL CHECK (text_to_image IN (0, 1)),
    image_id TEXT REFERENCES images(id),
    updated_at TEXT NOT NULL,
    PRIMARY KEY (entry_id, revision),
    CHECK (text_to_image = 0 OR type = 'prompt'),
    CHECK (image_id IS NULL OR text_to_image = 1)
);

CREATE INDEX IF NOT EXISTS version_images ON entry_versions (image_id)
    WHERE image_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS entry_version_images (
    entry_id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    position INTEGER NOT NULL CHECK (position >= 0),
    image_id TEXT NOT NULL REFERENCES images(id),
    model TEXT,
    PRIMARY KEY (entry_id, revision, position),
    FOREIGN KEY (entry_id, revision) REFERENCES entry_versions(entry_id, revision) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS revision_image_references ON entry_version_images (image_id);
"""

VERSION_SELECT = """
SELECT entries.id, entries.created_at, entries.deleted_at, entries.pinned_at, entry_versions.*,
    (
        SELECT json_group_array(json_object('image_id', image_id, 'model', model))
        FROM (
            SELECT image_id, model
            FROM entry_version_images
            WHERE entry_id = entry_versions.entry_id AND revision = entry_versions.revision
            ORDER BY position
        )
    ) AS image_refs
FROM entries JOIN entry_versions ON entries.id = entry_versions.entry_id
"""

CURRENT_SELECT = VERSION_SELECT + " WHERE entries.revision = entry_versions.revision"


class Store:
    def __init__(self, path: Path):
        self.path = path
        self.images_dir = path.with_name(path.name + ".images")
        self.media_lock_path = path.with_name(path.name + ".media.lock")

    def connect(self):
        connection = sqlite3.connect(self.path, isolation_level=None, timeout=10)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        return closing(connection)

    def initialize(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.images_dir.mkdir(mode=0o700, exist_ok=True)
        with self.connect() as connection:
            connection.execute("PRAGMA journal_mode = WAL")
            connection.executescript(SCHEMA)
        with self.transaction(write=True, prune_images=True) as connection:
            self.prune_legacy_exports()
            columns = {row["name"] for row in connection.execute("PRAGMA table_info(entries)")}
            if "deleted_at" not in columns:
                connection.execute("ALTER TABLE entries ADD COLUMN deleted_at TEXT")
            if "pinned_at" not in columns:
                connection.execute("ALTER TABLE entries ADD COLUMN pinned_at TEXT")
            missing_current = connection.execute("""
                SELECT 1 FROM entries WHERE NOT EXISTS (
                    SELECT 1 FROM entry_versions
                    WHERE entry_id = entries.id AND revision = entries.revision
                ) LIMIT 1
            """).fetchone()
            if missing_current:
                raise ValueError("有条目缺少当前内容，无法清理旧记录。")
            removed_history = connection.execute("""
                DELETE FROM entry_versions WHERE revision <> (
                    SELECT revision FROM entries WHERE id = entry_versions.entry_id
                )
            """).rowcount
            connection.execute("""
                INSERT INTO entry_version_images (entry_id, revision, position, image_id, model)
                SELECT entry_id, revision, 0, image_id, NULL
                FROM entry_versions AS version
                WHERE image_id IS NOT NULL AND NOT EXISTS (
                    SELECT 1 FROM entry_version_images AS reference
                    WHERE reference.entry_id = version.entry_id AND reference.revision = version.revision
                )
            """)
            image_columns = {row["name"] for row in connection.execute("PRAGMA table_info(images)")}
            if "size_bytes" not in image_columns:
                connection.execute("ALTER TABLE images ADD COLUMN size_bytes INTEGER NOT NULL DEFAULT 0")
            removed_images = delete_unreferenced_images(connection)
            legacy_ids = [row[0] for row in connection.execute("SELECT id FROM images WHERE size_bytes = 0")]
            for image_id in legacy_ids:
                data = connection.execute("SELECT data FROM images WHERE id = ?", (image_id,)).fetchone()[0]
                if not data or hashlib.sha256(data).hexdigest() != image_id:
                    raise ValueError("旧版示例图校验失败。")
                self.write_image(image_id, data)
                connection.execute(
                    "UPDATE images SET data = X'', size_bytes = ? WHERE id = ?", (len(data), image_id)
                )
        if removed_history or removed_images or legacy_ids:
            with self.media_lock(write=True), self.connect() as connection:
                try:
                    connection.execute("VACUUM")
                    connection.execute("PRAGMA wal_checkpoint(TRUNCATE)")
                except sqlite3.OperationalError:
                    LOG.exception("Could not compact the migrated library database")

    def prune_legacy_exports(self):
        # Older deployments pinned originals while streaming an archive.
        for directory in self.images_dir.glob(".export-*"):
            if directory.is_symlink() or not directory.is_dir():
                continue
            try:
                with (directory / ".lease").open("rb") as lease:
                    fcntl.flock(lease, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    shutil.rmtree(directory)
            except BlockingIOError:
                continue
            except FileNotFoundError:
                shutil.rmtree(directory, ignore_errors=True)

    def image_path(self, image_id: str) -> Path:
        if not IMAGE_ID_PATTERN.fullmatch(image_id):
            raise ValueError("无效的示例图编号。")
        return self.images_dir / image_id

    @contextmanager
    def media_lock(self, *, write: bool = False):
        fd = os.open(self.media_lock_path, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
        with os.fdopen(fd, "r+b") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX if write else fcntl.LOCK_SH)
            yield

    def write_image(self, image_id: str, data: bytes):
        path = self.image_path(image_id)
        if path.is_file() and path.read_bytes() == data:
            return
        if shutil.disk_usage(self.images_dir).free < MIN_IMAGE_DISK_FREE_BYTES + len(data):
            raise HTTPException(507, "服务器剩余磁盘空间不足，示例图暂时无法保存。")
        temporary = None
        try:
            with NamedTemporaryFile(dir=self.images_dir, prefix=".upload-", delete=False) as file:
                temporary = Path(file.name)
                file.write(data)
                file.flush()
                os.fsync(file.fileno())
            temporary.replace(path)
            fd = os.open(self.images_dir, os.O_RDONLY | os.O_DIRECTORY)
            try:
                os.fsync(fd)
            finally:
                os.close(fd)
        finally:
            if temporary is not None:
                temporary.unlink(missing_ok=True)

    def prune_images(self, connection: sqlite3.Connection):
        try:
            # Legacy rows still contain their own copy after a failed migration.
            columns = {row["name"] for row in connection.execute("PRAGMA table_info(images)")}
            query = "SELECT id FROM images WHERE size_bytes > 0" if "size_bytes" in columns else None
            retained = {row[0] for row in connection.execute(query)} if query else set()
            for path in self.images_dir.iterdir():
                if path.name.startswith(".upload-") or (
                    IMAGE_ID_PATTERN.fullmatch(path.name) and path.name not in retained
                ):
                    path.unlink(missing_ok=True)
        except (OSError, sqlite3.Error):
            LOG.exception("Could not remove unreferenced library image files")

    @contextmanager
    def transaction(self, *, write: bool = False, prune_images: bool = False):
        with (self.media_lock(write=True) if write else nullcontext()), self.connect() as connection:
            connection.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            try:
                yield connection
                connection.commit()
            except BaseException:
                connection.rollback()
                if write:
                    self.prune_images(connection)
                raise
            if prune_images:
                self.prune_images(connection)


def revision_images(row: sqlite3.Row) -> list[ImageReference]:
    return [ImageReference.model_construct(**item) for item in json.loads(row["image_refs"])]


def record(row: sqlite3.Row) -> dict:
    images = [
        item | {
            "image_url": f"/api/images/{item['image_id']}",
            "thumbnail_url": f"/api/images/{item['image_id']}/thumbnail",
        }
        for item in json.loads(row["image_refs"])
    ]
    return {
        "id": row["id"],
        "type": row["type"],
        "title": row["title"],
        "purpose": row["purpose"],
        "body": row["body"],
        "tags": json.loads(row["tags"]),
        "text_to_image": bool(row["text_to_image"]),
        "image_url": images[0]["image_url"] if images else None,
        "images": images,
        "revision": row["revision"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
        "pinned_at": row["pinned_at"],
    }


def fetch_current(connection: sqlite3.Connection, entry_id: str, *, trashed: bool = False) -> sqlite3.Row:
    condition = "IS NOT NULL" if trashed else "IS NULL"
    row = connection.execute(
        CURRENT_SELECT + " AND entries.id = ? AND entries.deleted_at " + condition,
        (entry_id,),
    ).fetchone()
    if row is None:
        raise HTTPException(404, "找不到该条目。")
    return row


def require_revision(current: sqlite3.Row, expected: int):
    if current["revision"] != expected:
        raise HTTPException(409, "此条目已更新，请刷新后重试。")


def save_image(
    store: Store, connection: sqlite3.Connection, image_id: str, mime_type: str, data: bytes,
    thumbnail: bytes | None = None,
):
    exists = connection.execute("SELECT 1 FROM images WHERE id = ?", (image_id,)).fetchone() is not None
    if not exists or not store.image_path(image_id).is_file():
        store.write_image(image_id, data)
    if not exists:
        connection.execute(
            "INSERT INTO images (id, mime_type, data, size_bytes) VALUES (?, ?, X'', ?)",
            (image_id, mime_type, len(data)),
        )
    if thumbnail is not None:
        connection.execute(
            "INSERT INTO image_thumbnails VALUES (?, ?) ON CONFLICT(image_id) DO NOTHING",
            (image_id, thumbnail),
        )


def save_revision(
    connection: sqlite3.Connection,
    entry_id: str,
    revision: int,
    fields: EntryFields,
    updated_at: str,
    images: list[ImageReference],
):
    first_image_id = images[0].image_id if images else None
    connection.execute(
        """
        INSERT INTO entry_versions (entry_id, revision, type, title, purpose, body, tags,
            text_to_image, image_id, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            entry_id, revision, fields.type, fields.title, fields.purpose, fields.body,
            json.dumps(fields.tags, ensure_ascii=False), fields.text_to_image, first_image_id, updated_at,
        ),
    )
    connection.executemany(
        """
        INSERT INTO entry_version_images (entry_id, revision, position, image_id, model)
        VALUES (?, ?, ?, ?, ?)
        """,
        (
            (entry_id, revision, position, reference.image_id, reference.model)
            for position, reference in enumerate(images)
        ),
    )


def publish_revision(
    connection: sqlite3.Connection,
    current: sqlite3.Row,
    fields: EntryFields,
    images: list[ImageReference],
):
    entry_id = current["id"]
    revision = current["revision"] + 1
    save_revision(connection, entry_id, revision, fields, max(timestamp(), current["updated_at"]), images)
    connection.execute("UPDATE entries SET revision = ? WHERE id = ?", (revision, entry_id))
    connection.execute(
        "DELETE FROM entry_versions WHERE entry_id = ? AND revision = ?", (entry_id, current["revision"])
    )


def delete_unreferenced_images(connection: sqlite3.Connection) -> int:
    return connection.execute("""
        DELETE FROM images
        WHERE NOT EXISTS (SELECT 1 FROM entry_version_images WHERE image_id = images.id)
          AND NOT EXISTS (SELECT 1 FROM entry_versions WHERE image_id = images.id)
    """).rowcount


def entry_fields(row: sqlite3.Row) -> dict:
    values = {name: row[name] for name in EntryFields.model_fields}
    values["tags"] = json.loads(row["tags"])
    values["text_to_image"] = bool(row["text_to_image"])
    return values


def check_capacity(connection: sqlite3.Connection):
    entry_count = connection.execute("SELECT count(*) FROM entries").fetchone()[0]
    text_bytes = connection.execute(
        """
        SELECT COALESCE(sum(
            length(CAST(title AS BLOB)) + length(CAST(purpose AS BLOB)) +
            length(CAST(body AS BLOB)) + length(CAST(tags AS BLOB))
        ), 0) FROM entry_versions
        """
    ).fetchone()[0]
    text_bytes += connection.execute(
        "SELECT COALESCE(sum(length(CAST(model AS BLOB))), 0) FROM entry_version_images"
    ).fetchone()[0]
    image_bytes = connection.execute("SELECT COALESCE(sum(size_bytes), 0) FROM images").fetchone()[0]
    if image_bytes > MAX_IMAGE_STORAGE_BYTES:
        raise HTTPException(413, "示例图已达到 5 GB 上限，请移除用不到的示例图，或清理回收站条目。")
    if entry_count > MAX_ENTRIES or text_bytes > MAX_TEXT_STORAGE_BYTES:
        raise HTTPException(413, "资料库容量已满，请永久清理用不到的条目。")


def create_entry(
    connection: sqlite3.Connection, fields: EntryFields, images: list[ImageReference]
) -> dict:
    entry_id = uuid4().hex
    created_at = timestamp()
    connection.execute(
        "INSERT INTO entries (id, revision, created_at) VALUES (?, 1, ?)",
        (entry_id, created_at),
    )
    save_revision(connection, entry_id, 1, fields, created_at, images)
    check_capacity(connection)
    return record(fetch_current(connection, entry_id))


PreparedImage = tuple[ImageReference, ProcessedImage | None]


def as_prepared_image(image: ProcessedImage, model: str | None) -> PreparedImage:
    reference = ImageReference(image_id=hashlib.sha256(image.data).hexdigest(), model=model)
    return reference, image


def prepare_images(
    value: EntryInput, processor: ImageProcessor, staging: PreparedUploads, owner: str,
) -> list[PreparedImage]:
    if value.image is not None:
        return [as_prepared_image(process_legacy_upload(processor, value.image), None)]
    prepared = []
    uploads = {}
    for item in value.images:
        if item.upload_id is not None:
            if item.upload_id not in uploads:
                uploads[item.upload_id] = as_prepared_image(staging.load(item.upload_id, owner), item.model)
            reference, image = uploads[item.upload_id]
            prepared.append((reference.model_copy(update={"model": item.model}), image))
        elif item.image is not None:
            key = (item.image.mime_type, item.image.data_base64)
            if key not in uploads:
                uploads[key] = as_prepared_image(process_legacy_upload(processor, item.image), item.model)
            reference, image = uploads[key]
            prepared.append((reference.model_copy(update={"model": item.model}), image))
        else:
            prepared.append((ImageReference(image_id=item.image_id, model=item.model), None))
    return prepared


def resolve_images(
    store: Store,
    connection: sqlite3.Connection,
    value: EntryInput,
    current: list[ImageReference],
    prepared: list[PreparedImage],
) -> list[ImageReference]:
    if not value.text_to_image:
        return []
    if "images" in value.model_fields_set:
        available = {reference.image_id for reference in current}
        unlabeled = Counter(reference.image_id for reference in current if reference.model is None)
        for reference, image in prepared:
            if image is not None:
                save_image(store, connection, reference.image_id, image.mime_type, image.data, image.thumbnail)
                continue
            if reference.image_id not in available:
                raise HTTPException(422, "已有示例图须来自正在编辑的条目。")
            if reference.model is None:
                if not unlabeled[reference.image_id]:
                    raise HTTPException(422, "仅已有的无模型示例图可以保留空模型。")
                unlabeled[reference.image_id] -= 1
        return [reference for reference, _ in prepared]
    if "image" not in value.model_fields_set:
        return current
    if not prepared:
        return current[1:]
    reference, image = prepared[0]
    if current and current[0].image_id == reference.image_id:
        return current
    if image is not None:
        save_image(store, connection, reference.image_id, image.mime_type, image.data, image.thumbnail)
    return [reference, *current[1:]]


def get_thumbnail(store: Store, image_id: str) -> bytes:
    cache_query = "SELECT data FROM image_thumbnails WHERE image_id = ?"
    params = (image_id,)
    with store.connect() as connection:
        thumbnail = connection.execute(cache_query, params).fetchone()
    if thumbnail is not None:
        return thumbnail["data"]

    stripe = int(image_id[:2], 16) % len(THUMBNAIL_LOCKS)
    with THUMBNAIL_LOCKS[stripe]:
        with store.media_lock(), store.connect() as connection:
            thumbnail = connection.execute(cache_query, params).fetchone()
            if thumbnail is not None:
                return thumbnail["data"]
            if connection.execute("SELECT 1 FROM images WHERE id = ?", params).fetchone() is None:
                raise HTTPException(404, "找不到该示例图片。")
            try:
                source = store.image_path(image_id).read_bytes()
            except FileNotFoundError as error:
                raise HTTPException(404, "找不到该示例图片。") from error

        try:
            with Image.open(io.BytesIO(source), formats=tuple(IMAGE_FORMATS.values())) as image:
                data = encode_thumbnail(image)
        except IMAGE_ERRORS as error:
            raise HTTPException(422, "无法生成该示例图的缩略图。") from error

        with store.transaction(write=True) as connection:
            connection.execute(
                """
                INSERT INTO image_thumbnails (image_id, data)
                SELECT id, ? FROM images WHERE id = ?
                ON CONFLICT(image_id) DO NOTHING
                """,
                (data, image_id),
            )
            thumbnail = connection.execute(cache_query, params).fetchone()
            if thumbnail is None:
                # The image was permanently removed while the thumbnail was being encoded.
                raise HTTPException(404, "找不到该示例图片。")
            return thumbnail["data"]


def create_app() -> FastAPI:
    session = LibrarySession(
        os.getenv("PROMPT_LIBRARY_USER", ""),
        os.getenv("PROMPT_LIBRARY_PASSWORD", ""),
        os.getenv("PROMPT_LIBRARY_BASE_PATH", "/"),
    )
    store = Store(Path(os.getenv("PROMPT_LIBRARY_DB", str(ROOT / ".data" / "library.sqlite3"))))
    staging = PreparedUploads(store.images_dir / ".prepared")
    processor = ImageProcessor(os.getenv("PROMPT_LIBRARY_IMAGE_SERVICE_URL", ""), os.getenv("IMAGE_SERVICE_KEY", ""))

    async def clean_previews():
        while True:
            await asyncio.sleep(300)
            try:
                await run_in_threadpool(staging.clean)
            except OSError:
                LOG.exception("Could not remove expired image previews")

    @asynccontextmanager
    async def lifespan(_app):
        store.initialize()
        staging.initialize()
        cleanup = asyncio.create_task(clean_previews())
        try:
            yield
        finally:
            cleanup.cancel()
            with suppress(asyncio.CancelledError):
                await cleanup

    app = FastAPI(
        title="私人提示词库",
        lifespan=lifespan,
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )
    app.add_middleware(
        LibraryAccess, session=session,
        max_json=IMAGE_BASE64_LENGTH + 512 * 1024,
        max_upload=MAX_IMAGES_PER_ENTRY * IMAGE_BASE64_LENGTH + 512 * 1024,
    )

    @app.exception_handler(RequestValidationError)
    async def validation_error(_request, error):
        details = [{key: issue[key] for key in ("loc", "msg", "type")} for issue in error.errors()]
        return JSONResponse({"detail": jsonable_encoder(details)}, status_code=422)

    @app.api_route("/signin", methods=["GET", "HEAD"], include_in_schema=False)
    def login_page(request: Request):
        if not session.required or session.has_session(request.headers):
            return session.redirect()
        return FileResponse(ROOT / "web" / "signin.html", headers={
            "Content-Security-Policy": (
                "default-src 'self'; object-src 'none'; base-uri 'none'; "
                "form-action 'self'; frame-ancestors 'none'"
            ),
        })

    @app.post("/signin", include_in_schema=False)
    async def submit_login(request: Request):
        return await session.signin(request)

    @app.post("/signout", include_in_schema=False)
    def submit_logout(request: Request):
        response = session.redirect("signin" if session.required else "")
        session.cookie(response, request, create=False)
        return response

    @app.get("/healthz")
    def health():
        with store.connect() as connection:
            connection.execute("SELECT id FROM entries LIMIT 1").fetchone()
        return {"status": "ok"}

    @app.get("/api/entries")
    def entries():
        with store.connect() as connection:
            rows = connection.execute(
                CURRENT_SELECT + """
                AND entries.deleted_at IS NULL
                ORDER BY entry_versions.updated_at DESC, entries.id
                """
            )
            return {"entries": [record(row) for row in rows]}

    @app.get("/api/entries/{entry_id}")
    def get_entry(entry_id: str):
        with store.connect() as connection:
            return record(fetch_current(connection, entry_id))

    @app.post("/api/entries", status_code=201)
    def add_entry(value: EntryInput, request: Request):
        prepared = prepare_images(value, processor, staging, request.state.prepared_owner)
        with store.transaction(write=True) as connection:
            images = resolve_images(store, connection, value, [], prepared)
            entry = create_entry(connection, value, images)
        staging.discard([item.upload_id for item in value.images if item.upload_id is not None])
        return entry

    @app.put("/api/entries/{entry_id}")
    def update_entry(entry_id: str, value: UpdateInput, request: Request):
        prepared = prepare_images(value, processor, staging, request.state.prepared_owner)
        with store.transaction(write=True, prune_images=True) as connection:
            current = fetch_current(connection, entry_id)
            require_revision(current, value.revision)
            if "text_to_image" not in value.model_fields_set and value.type == "prompt":
                value = value.model_copy(update={"text_to_image": bool(current["text_to_image"])})
            current_images = revision_images(current)
            images = resolve_images(store, connection, value, current_images, prepared)
            incoming_fields = value.model_dump(include=set(EntryFields.model_fields))
            if images != current_images or incoming_fields != entry_fields(current):
                publish_revision(connection, current, value, images)
                delete_unreferenced_images(connection)
                check_capacity(connection)
                current = fetch_current(connection, entry_id)
            entry = record(current)
        staging.discard([item.upload_id for item in value.images if item.upload_id is not None])
        return entry

    @app.put("/api/entries/{entry_id}/pin")
    def pin_entry(entry_id: str, value: PinInput):
        with store.transaction(write=True) as connection:
            current = fetch_current(connection, entry_id)
            pinned_at = current["pinned_at"]
            if value.pinned != (pinned_at is not None):
                pinned_at = max(timestamp(), current["created_at"]) if value.pinned else None
                connection.execute("UPDATE entries SET pinned_at = ? WHERE id = ?", (pinned_at, entry_id))
            return record(current) | {"pinned_at": pinned_at}

    @app.post("/api/entries/{entry_id}/duplicate", status_code=201)
    def duplicate_entry(entry_id: str, value: RevisionInput):
        with store.transaction(write=True) as connection:
            current = fetch_current(connection, entry_id)
            require_revision(current, value.revision)
            fields = entry_fields(current)
            suffix = "（副本）"
            fields["title"] = fields["title"][:MAX_TITLE_LENGTH - len(suffix)].rstrip() + suffix
            return create_entry(connection, EntryFields.model_construct(**fields), revision_images(current))

    @app.delete("/api/entries/{entry_id}", status_code=204)
    def delete_entry(entry_id: str, revision: Annotated[int, Query(ge=1)]):
        with store.transaction(write=True) as connection:
            current = fetch_current(connection, entry_id)
            require_revision(current, revision)
            connection.execute(
                "UPDATE entries SET deleted_at = ? WHERE id = ?",
                (max(timestamp(), current["updated_at"]), entry_id),
            )
        return Response(status_code=204)

    @app.get("/api/trash")
    def list_trash():
        with store.connect() as connection:
            rows = connection.execute(
                CURRENT_SELECT + " AND entries.deleted_at IS NOT NULL ORDER BY entries.deleted_at DESC, entries.id"
            )
            return {"entries": [record(row) | {"deleted_at": row["deleted_at"]} for row in rows]}

    @app.post("/api/trash/{entry_id}/restore")
    def restore_trash(entry_id: str, value: RevisionInput):
        with store.transaction(write=True) as connection:
            current = fetch_current(connection, entry_id, trashed=True)
            require_revision(current, value.revision)
            fields = EntryFields.model_construct(**entry_fields(current))
            publish_revision(connection, current, fields, revision_images(current))
            connection.execute("UPDATE entries SET deleted_at = NULL WHERE id = ?", (entry_id,))
            check_capacity(connection)
            return record(fetch_current(connection, entry_id))

    @app.delete("/api/trash/{entry_id}", status_code=204)
    def purge_trash(entry_id: str, revision: Annotated[int, Query(ge=1)]):
        with store.transaction(write=True, prune_images=True) as connection:
            require_revision(fetch_current(connection, entry_id, trashed=True), revision)
            connection.execute("DELETE FROM entries WHERE id = ?", (entry_id,))
            delete_unreferenced_images(connection)
        return Response(status_code=204)

    @app.post("/api/tags/rename")
    def rename_tag(value: RenameTagInput):
        source_key = value.from_tag.casefold()
        target_key = value.to_tag.casefold()
        updated = 0
        with store.transaction(write=True) as connection:
            rows = connection.execute(CURRENT_SELECT + " ORDER BY entries.id").fetchall()
            target_label = value.to_tag
            if source_key != target_key:
                target_label = next(
                    (
                        tag for row in rows for tag in json.loads(row["tags"])
                        if tag.casefold() == target_key
                    ),
                    target_label,
                )
            for row in rows:
                fields = entry_fields(row)
                if not any(tag.casefold() == source_key for tag in fields["tags"]):
                    continue
                tags = [
                    target_label if tag.casefold() in {source_key, target_key} else tag
                    for tag in fields["tags"]
                ]
                merged = list(dict.fromkeys(tags))
                if merged != fields["tags"]:
                    fields["tags"] = merged
                    publish_revision(
                        connection, row, EntryFields.model_construct(**fields), revision_images(row)
                    )
                    updated += 1
            check_capacity(connection)
        return {"updated": updated}

    @app.post("/api/images/prepare")
    async def prepare_image(request: Request):
        mime_type = request.headers["content-type"].partition(";")[0].strip().casefold()
        with processor.reserve():
            if shutil.disk_usage(staging.directory).free < MIN_IMAGE_DISK_FREE_BYTES + MAX_SOURCE_BYTES:
                raise HTTPException(507, "服务器剩余磁盘空间不足，图片暂时无法上传。")
            try:
                with TemporaryFile(dir=staging.directory) as source:
                    async for chunk in request.stream():
                        if chunk:
                            await run_in_threadpool(source.write, chunk)
                    size = source.tell()
                    if not size:
                        raise HTTPException(422, "请选择有效的图片文件。")
                    source.seek(0)
                    result = await run_in_threadpool(processor.process, source, size, mime_type)
            except OSError as error:
                if error.errno in {errno.ENOSPC, errno.EDQUOT}:
                    raise HTTPException(507, "服务器剩余磁盘空间不足，图片暂时无法上传。") from error
                raise
            return await run_in_threadpool(stage_preview, result, size, request.state.prepared_owner)

    def stage_preview(image: ProcessedImage, original_size: int, owner: str):
        upload_id = staging.stage(owner, image)
        return {
            "upload_id": upload_id,
            "mime_type": image.mime_type,
            "original_bytes": original_size,
            "stored_bytes": len(image.data),
            "preview_url": f"/api/images/prepared/{upload_id}",
            "thumbnail_url": f"/api/images/prepared/{upload_id}/thumbnail",
        }

    @app.post("/api/images/{image_id}/prepare")
    def prepare_existing_image(image_id: ImageId, request: Request):
        with processor.reserve():
            with store.media_lock(), store.connect() as connection:
                row = connection.execute("SELECT mime_type, size_bytes FROM images WHERE id = ?", (image_id,)).fetchone()
                if row is None:
                    raise HTTPException(404, "找不到该示例图片。")
                try:
                    source = store.image_path(image_id).open("rb")
                except FileNotFoundError as error:
                    raise HTTPException(404, "找不到该示例图片。") from error
            with source:
                result = processor.process(source, row["size_bytes"], row["mime_type"])
            return stage_preview(result, row["size_bytes"], request.state.prepared_owner)

    @app.get("/api/images/prepared/{upload_id}")
    def prepared_image(upload_id: UploadId, request: Request):
        image = staging.load(upload_id, request.state.prepared_owner)
        return Response(image.data, media_type=image.mime_type, headers={
            "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
        })

    @app.get("/api/images/prepared/{upload_id}/thumbnail")
    def prepared_thumbnail(upload_id: UploadId, request: Request):
        thumbnail = staging.thumbnail(upload_id, request.state.prepared_owner)
        return Response(thumbnail, media_type=THUMBNAIL_MIME_TYPE, headers={
            "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
        })

    @app.get("/api/images/{image_id}")
    def image(image_id: ImageId):
        with store.media_lock(), store.connect() as connection:
            row = connection.execute(
                "SELECT mime_type FROM images WHERE id = ?", (image_id,)
            ).fetchone()
            if row is None:
                raise HTTPException(404, "找不到该示例图片。")
            try:
                data = store.image_path(image_id).read_bytes()
            except FileNotFoundError as error:
                raise HTTPException(404, "找不到该示例图片。") from error
        return Response(
            data, media_type=row["mime_type"], headers={
                "X-Content-Type-Options": "nosniff",
                "Cache-Control": "private, no-store",
            },
        )

    @app.get("/api/images/{image_id}/thumbnail")
    def image_thumbnail(image_id: ImageId):
        return Response(
            get_thumbnail(store, image_id),
            media_type=THUMBNAIL_MIME_TYPE,
            headers={
                "X-Content-Type-Options": "nosniff",
                "Cache-Control": "private, no-store",
            },
        )

    @app.get("/", include_in_schema=False)
    def index():
        return FileResponse(ROOT / "web" / "index.html", headers={"Cache-Control": "no-cache"})

    app.mount("/assets", StaticFiles(directory=ROOT / "web" / "assets", check_dir=False), name="assets")
    return app


app = create_app()
