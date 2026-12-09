"""Client and temporary upload storage for the private image processor."""

from __future__ import annotations

import http.client
import json
import logging
import os
import re
import shutil
import time
from contextlib import closing, contextmanager
from dataclasses import dataclass
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import Lock
from typing import BinaryIO
from urllib.parse import urlsplit
from uuid import uuid4

from fastapi import HTTPException


LOG = logging.getLogger(__name__)
IMAGE_TYPES = frozenset({"image/jpeg", "image/png", "image/webp", "image/gif"})
MAX_SOURCE_BYTES = 20 * 1024**2
MAX_IMAGE_BYTES = 5 * 1024**2
MAX_THUMBNAIL_BYTES = 256 * 1024
MIN_IMAGE_DISK_FREE_BYTES = 2 * 1024**3
PREPARED_TTL = 30 * 60
MAX_PREPARED_UPLOADS = 32
UPLOAD_ID_PATTERN = re.compile(r"^[a-f0-9]{32}$")
MAX_RESPONSE_BYTES = MAX_IMAGE_BYTES + MAX_THUMBNAIL_BYTES
PREVIEW_EXPIRED = "图片预览已过期，请重新处理这张图片。"


@dataclass(frozen=True)
class ProcessedImage:
    mime_type: str
    data: bytes
    thumbnail: bytes


class ImageProcessor:
    def __init__(self, url: str, key: str):
        self.address = urlsplit(url)
        self.key = key
        if url and (
            self.address.scheme != "http" or not self.address.hostname
            or self.address.username is not None or self.address.path not in {"", "/"}
            or self.address.query or self.address.fragment
        ):
            raise ValueError("The image service URL must be an internal HTTP origin.")
        if url:
            self.address.port  # Validate the configured port during startup.
        self.slot = Lock()

    @contextmanager
    def reserve(self):
        if not self.address.hostname:
            raise HTTPException(503, "图片处理服务暂不可用，请稍后重试。")
        if not self.slot.acquire(blocking=False):
            raise HTTPException(429, "正在处理另一张图片，请稍后重试。")
        try:
            yield
        finally:
            self.slot.release()

    def process(self, source: BinaryIO, size: int, mime_type: str) -> ProcessedImage:
        try:
            with closing(http.client.HTTPConnection(self.address.hostname, self.address.port, timeout=30)) as client:
                client.request("POST", "/internal/v1/images/prepare", body=source, headers={
                    "Content-Type": mime_type,
                    "Content-Length": str(size),
                    "X-Image-Service-Key": self.key,
                })
                with client.getresponse() as response:
                    if response.status in {400, 408, 413, 415, 422, 429, 503}:
                        try:
                            detail = json.loads(response.read(4096))["detail"]
                        except (ValueError, KeyError, TypeError):
                            detail = None
                        if isinstance(detail, str) and len(detail) <= 160:
                            raise HTTPException(response.status, detail)
                    if response.status != 200:
                        raise ValueError(f"unexpected image service status {response.status}")
                    if response.headers.get_content_type() != "application/octet-stream":
                        raise ValueError("unexpected image service content type")
                    mime = response.headers["X-Image-Mime-Type"]
                    length = int(response.headers["X-Image-Length"] or "0")
                    payload = response.read(MAX_RESPONSE_BYTES + 1)
                    if mime not in IMAGE_TYPES or not 0 < length <= MAX_IMAGE_BYTES:
                        raise ValueError("invalid prepared image metadata")
                    thumbnail = payload[length:]
                    if not 0 < len(thumbnail) <= MAX_THUMBNAIL_BYTES or (
                        thumbnail[:4] != b"RIFF" or thumbnail[8:12] != b"WEBP"
                    ):
                        raise ValueError("invalid prepared thumbnail")
                    return ProcessedImage(mime, payload[:length], thumbnail)
        except TimeoutError as error:
            LOG.warning("Image processor timed out")
            raise HTTPException(504, "图片处理超时，请稍后重试。") from error
        except (OSError, http.client.HTTPException, ValueError) as error:
            LOG.warning("Image processor unavailable: %s", error)
            raise HTTPException(503, "图片处理服务暂不可用，请稍后重试。") from error


class PreparedUploads:
    def __init__(self, directory: Path):
        self.directory = directory
        self.lock = Lock()

    def initialize(self):
        self.directory.mkdir(mode=0o700, exist_ok=True)
        self.clean()

    def clean(self):
        with self.lock:
            self._prune()

    def _prune(self) -> int:
        cutoff = time.time() - PREPARED_TTL
        remaining = 0
        for path in self.directory.iterdir():
            if not (path.name.endswith(".stage") or path.name.startswith(".pending-")):
                continue
            try:
                if path.stat().st_mtime <= cutoff:
                    path.unlink(missing_ok=True)
                else:
                    remaining += 1
            except FileNotFoundError:
                continue
        return remaining

    def stage(self, owner: str, image: ProcessedImage) -> str:
        with self.lock:
            if self._prune() >= MAX_PREPARED_UPLOADS:
                raise HTTPException(429, "待保存图片过多，请先保存当前条目，或稍后再试。")
            if shutil.disk_usage(self.directory).free < MIN_IMAGE_DISK_FREE_BYTES + MAX_RESPONSE_BYTES:
                raise HTTPException(507, "服务器剩余磁盘空间不足，图片暂时无法准备。")
            upload_id = uuid4().hex
            target = self.directory / (upload_id + ".stage")
            metadata = json.dumps([owner, image.mime_type, len(image.data)], separators=(",", ":")).encode("ascii")
            temporary = None
            try:
                with NamedTemporaryFile(dir=self.directory, prefix=".pending-", delete=False) as file:
                    temporary = Path(file.name)
                    file.write(metadata + b"\n")
                    file.write(image.data)
                    file.write(image.thumbnail)
                temporary.replace(target)
            finally:
                if temporary is not None:
                    temporary.unlink(missing_ok=True)
            return upload_id

    @contextmanager
    def _open(self, upload_id: str, owner: str):
        if not UPLOAD_ID_PATTERN.fullmatch(upload_id):
            raise ValueError("Invalid prepared upload id")
        path = self.directory / (upload_id + ".stage")
        with self.lock:
            try:
                with path.open("rb") as file:
                    if os.fstat(file.fileno()).st_mtime <= time.time() - PREPARED_TTL:
                        raise HTTPException(410, PREVIEW_EXPIRED)
                    saved_owner, mime_type, length = json.loads(file.readline(256))
                    if owner != saved_owner:
                        raise HTTPException(410, PREVIEW_EXPIRED)
                    yield file, mime_type, length
            except (FileNotFoundError, ValueError) as error:
                raise HTTPException(410, PREVIEW_EXPIRED) from error

    def load(self, upload_id: str, owner: str) -> ProcessedImage:
        with self._open(upload_id, owner) as (file, mime_type, length):
            return ProcessedImage(mime_type, file.read(length), file.read(MAX_THUMBNAIL_BYTES))

    def thumbnail(self, upload_id: str, owner: str) -> bytes:
        with self._open(upload_id, owner) as (file, _, length):
            file.seek(length, os.SEEK_CUR)
            return file.read(MAX_THUMBNAIL_BYTES)

    def discard(self, upload_ids: list[str]):
        with self.lock:
            for upload_id in upload_ids:
                try:
                    (self.directory / (upload_id + ".stage")).unlink(missing_ok=True)
                except OSError:
                    LOG.exception("Could not remove saved image preview")
