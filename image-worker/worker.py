from __future__ import annotations

import asyncio
import hmac
import io
import math
import os
import threading
import warnings
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from dataclasses import dataclass

from fastapi import FastAPI, HTTPException, Request, Response
from PIL import Image, ImageCms, ImageOps, PngImagePlugin, UnidentifiedImageError
from starlette.requests import ClientDisconnect


MIB = 1024 * 1024
MAX_UPLOAD_BYTES = 20 * MIB
MAX_IMAGE_BYTES = 5 * MIB
TARGET_IMAGE_BYTES = 2 * MIB
MAX_IMAGE_PIXELS = 24_000_000
MAX_EDGE = 2560
MAX_ENCODED_ALPHA_PIXELS = 3_200_000
MAX_THUMBNAIL_BYTES = 256 * 1024
THUMBNAIL_EDGE = 480
MAX_ANIMATION_FRAMES = 120
MAX_ANIMATION_FRAME_PIXELS = 8_000_000
MAX_ANIMATION_PIXELS = 64_000_000
MAX_ENCODED_ANIMATION_PIXELS = 12_000_000
MAX_ENCODED_ANIMATION_EDGE = 1600
FORMATS = {"image/png": "PNG", "image/jpeg": "JPEG", "image/webp": "WEBP", "image/gif": "GIF"}
IMAGE_ERRORS = (UnidentifiedImageError, OSError, ValueError, SyntaxError, TypeError, OverflowError, EOFError)

# Limit decompression before creating pixel buffers, including PNG metadata.
Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS
PngImagePlugin.MAX_TEXT_MEMORY = 8 * MIB
warnings.filterwarnings("error", category=Image.DecompressionBombWarning)


@dataclass(frozen=True)
class PreparedImage:
    mime_type: str
    image: bytes
    thumbnail: bytes


def bounded_frames(image: Image.Image):
    total_pixels = 0
    for index in range(MAX_ANIMATION_FRAMES + 1):
        try:
            image.seek(index)
        except EOFError:
            return
        frame_pixels = image.width * image.height
        if frame_pixels > MAX_ANIMATION_FRAME_PIXELS:
            raise HTTPException(413, "动图单帧像素过多，请缩小尺寸后重试。")
        total_pixels += frame_pixels
        if index == MAX_ANIMATION_FRAMES or total_pixels > MAX_ANIMATION_PIXELS:
            raise HTTPException(413, "动图帧数或总像素过多，请裁短动图或缩小尺寸后重试。")
        image.load()
        yield image


def convert_pixels(image: Image.Image, mode: str) -> Image.Image:
    converted = image.convert(mode)
    image.close()
    return converted


def webp_pixels(image: Image.Image, edge: int) -> tuple[Image.Image, bytes]:
    source_mode = image.mode
    has_alpha = image.has_transparency_data
    profile = image.info.get("icc_profile", b"")
    profile = profile if isinstance(profile, bytes) and len(profile) <= MIB else b""

    if image.mode in {"1", "P", "PA"} or (has_alpha and "A" not in image.getbands()):
        image = convert_pixels(image, "RGBA" if has_alpha else "RGB")
    elif image.mode.startswith("I;16"):
        image = convert_pixels(image, "I").point(lambda value: value / 257).convert("L")

    # Premultiply first and discard the source buffer before Lanczos allocates
    # its intermediate rows. Pillow's RGBA resize keeps both buffers alive.
    alpha_resize_mode = {"RGBA": "RGBa", "LA": "La"}.get(image.mode)
    if alpha_resize_mode and max(image.size) > edge:
        image = convert_pixels(image, alpha_resize_mode)
    image.thumbnail((edge, edge), Image.Resampling.LANCZOS, reducing_gap=2)
    ImageOps.exif_transpose(image, in_place=True)
    if image.mode == "La":
        image = convert_pixels(image, "LA")
    if profile and image.mode in {"CMYK", "L"}:
        try:
            rgb = ImageCms.profileToProfile(image, io.BytesIO(profile), ImageCms.createProfile("sRGB"), outputMode="RGB")
            return rgb, b""
        except (OSError, ImageCms.PyCMSError):
            pass

    mode = "RGBA" if has_alpha else "RGB"
    if image.mode != mode:
        image = convert_pixels(image, mode)
    # Only attach an RGB profile to a WebP image. Converted colors use sRGB.
    return image, profile if source_mode in {"RGB", "RGBA", "RGBX", "P", "PA"} else b""


def encode_webp(image: Image.Image, *, quality: int, icc_profile: bytes = b"", **options) -> bytes:
    output = io.BytesIO()
    image.save(output, "WEBP", quality=quality, method=3, icc_profile=icc_profile, **options)
    return output.getvalue()


def make_thumbnail(image: Image.Image, profile: bytes) -> bytes:
    for edge in (THUMBNAIL_EDGE, 360, 240):
        image.thumbnail((edge, edge), Image.Resampling.LANCZOS, reducing_gap=2)
        # Omitting the optional profile keeps the UI cache small when it is large.
        thumbnail = encode_webp(image, quality=76, icc_profile=profile if len(profile) <= 48 * 1024 else b"")
        if len(thumbnail) <= MAX_THUMBNAIL_BYTES:
            return thumbnail
    raise HTTPException(422, "无法生成示例图的缩略图。")


def prepare_static(image: Image.Image, data: bytes, mime_type: str) -> PreparedImage:
    compliant = max(image.size) <= MAX_EDGE and len(data) <= MAX_IMAGE_BYTES
    if compliant and len(data) <= TARGET_IMAGE_BYTES:
        pixels, profile = webp_pixels(image, THUMBNAIL_EDGE)
        return PreparedImage(mime_type, data, make_thumbnail(pixels, profile))

    edge = MAX_EDGE
    if image.has_transparency_data:
        scale = math.sqrt(MAX_ENCODED_ALPHA_PIXELS / (image.width * image.height))
        edge = min(edge, max(1, int(max(image.size) * scale)))
    pixels, profile = webp_pixels(image, edge)
    optimized = encode_webp(pixels, quality=85, icc_profile=profile)
    if len(optimized) > TARGET_IMAGE_BYTES:
        lighter = encode_webp(pixels, quality=80, icc_profile=profile)
        if len(lighter) <= TARGET_IMAGE_BYTES or len(optimized) > MAX_IMAGE_BYTES:
            optimized = lighter

    if compliant and len(optimized) >= len(data):
        return PreparedImage(mime_type, data, make_thumbnail(pixels, profile))

    for edge in (2048, 1600, 1280):
        if len(optimized) <= MAX_IMAGE_BYTES:
            break
        pixels.thumbnail((edge, edge), Image.Resampling.LANCZOS, reducing_gap=2)
        optimized = encode_webp(pixels, quality=82, icc_profile=profile)
    if len(optimized) > MAX_IMAGE_BYTES:
        raise HTTPException(413, "图片无法压到 5 MiB 内，请缩小图片尺寸后重试。")
    return PreparedImage("image/webp", optimized, make_thumbnail(pixels, profile))


def prepare_animation(image: Image.Image, data: bytes, mime_type: str) -> PreparedImage:
    if image.width * image.height > MAX_ANIMATION_FRAME_PIXELS:
        raise HTTPException(413, "动图单帧像素过多，请缩小尺寸后重试。")
    thumbnail_pixels, profile = webp_pixels(image.copy(), THUMBNAIL_EDGE)
    thumbnail = make_thumbnail(thumbnail_pixels, profile)

    if max(image.size) <= MAX_EDGE and len(data) <= MAX_IMAGE_BYTES:
        for frame in bounded_frames(image):
            if max(frame.size) > MAX_EDGE:
                raise HTTPException(413, "动图中有帧的长边超过 2560 像素，请缩小尺寸后重试。")
        return PreparedImage(mime_type, data, thumbnail)

    loop = image.info.get("loop", 1)
    # GIF's loop extension specifies repeats after the first play.
    if image.format == "GIF" and "loop" in image.info and loop:
        loop += 1
    has_poster = image.format == "PNG" and image.info.get("default_image", False)
    frames, durations = [], []
    total_pixels = 0
    for index, frame in enumerate(bounded_frames(image)):
        if has_poster and index == 0:
            continue
        width, height = frame.size
        scale = min(1, MAX_ENCODED_ANIMATION_EDGE / max(width, height))
        total_pixels += max(1, round(width * scale)) * max(1, round(height * scale))
        if total_pixels > MAX_ENCODED_ANIMATION_PIXELS:
            raise HTTPException(413, "动图过大，无法在保留全部动画帧的情况下压缩。请缩小尺寸或裁短后重试。")
        duration = frame.info.get("duration", 0)
        pixels, frame_profile = webp_pixels(frame.copy(), MAX_ENCODED_ANIMATION_EDGE)
        if not frames:
            profile = frame_profile
        frames.append(pixels)
        durations.append(max(0, round(duration)))

    if len(frames) < 2:
        raise HTTPException(422, "无法保留这张图片的动画，请先转换为动图 WebP 或 GIF 后重试。")
    optimized = encode_webp(
        frames[0], quality=82, icc_profile=profile, save_all=True, append_images=frames[1:],
        duration=durations, loop=min(loop, 65535),
    )
    if len(optimized) > MAX_IMAGE_BYTES:
        raise HTTPException(413, "动图无法压到 5 MiB 内，请缩小尺寸或裁短后重试。")
    with Image.open(io.BytesIO(optimized), formats=("WEBP",)) as result:
        if not result.is_animated:
            raise HTTPException(422, "无法保留这张图片的动画，请先转换为动图 WebP 或 GIF 后重试。")
    return PreparedImage("image/webp", optimized, thumbnail)


def prepare_image(data: bytes, mime_type: str) -> PreparedImage:
    expected_format = FORMATS[mime_type]
    try:
        with Image.open(io.BytesIO(data), formats=(expected_format,)) as source:
            if source.width * source.height > MAX_IMAGE_PIXELS:
                raise HTTPException(413, "图片总像素数须在 2400 万以内。")
            source.verify()
        with Image.open(io.BytesIO(data), formats=(expected_format,)) as source:
            if getattr(source, "is_animated", False):
                return prepare_animation(source, data, mime_type)
            return prepare_static(source, data, mime_type)
    except (Image.DecompressionBombWarning, Image.DecompressionBombError) as error:
        raise HTTPException(413, "图片总像素数须在 2400 万以内。") from error
    except IMAGE_ERRORS as error:
        raise HTTPException(422, "示例图片无效或格式不匹配。") from error


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.key = os.environ.get("IMAGE_SERVICE_KEY", "").encode()
    app.state.slot = threading.Lock()
    with ThreadPoolExecutor(max_workers=1, thread_name_prefix="image-codec") as pool:
        app.state.pool = pool
        yield


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.get("/healthz")
async def health():
    return {"status": "ok"}


@app.post("/internal/v1/images/prepare")
async def prepare(request: Request):
    key = request.app.state.key
    if key and not hmac.compare_digest(key, request.headers.get("x-image-service-key", "").encode()):
        raise HTTPException(403, "图像服务凭证无效。")
    mime_type = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if mime_type not in FORMATS:
        raise HTTPException(415, "请选择 PNG、JPEG、WebP 或 GIF 图片。")
    content_length = request.headers.get("content-length")
    if content_length is not None:
        if not content_length.isascii() or not content_length.isdecimal():
            raise HTTPException(400, "上传文件大小无效。")
        if len(content_length) > 8 or int(content_length) > MAX_UPLOAD_BYTES:
            raise HTTPException(413, "单张图片上传上限为 20 MiB。")

    slot = request.app.state.slot
    if not slot.acquire(blocking=False):
        raise HTTPException(429, "图片服务正在处理另一张图，请稍后重试。", headers={"Retry-After": "1"})

    job = None
    try:
        size = 0
        with io.BytesIO() as upload:
            try:
                async with asyncio.timeout(30):
                    async for chunk in request.stream():
                        size += len(chunk)
                        if size > MAX_UPLOAD_BYTES:
                            raise HTTPException(413, "单张图片上传上限为 20 MiB。")
                        upload.write(chunk)
            except TimeoutError as error:
                raise HTTPException(408, "图片上传超时，请重试。") from error
            except ClientDisconnect as error:
                raise HTTPException(400, "图片上传已中断。") from error
            if not size:
                raise HTTPException(400, "请选择有效的图片文件。")
            job = request.app.state.pool.submit(prepare_image, upload.getvalue(), mime_type)
        # Release on codec completion even if the HTTP request is cancelled.
        job.add_done_callback(lambda _: slot.release())
        result = await asyncio.wrap_future(job)
    finally:
        if job is None:
            slot.release()

    return Response(
        result.image + result.thumbnail,
        media_type="application/octet-stream",
        headers={"X-Image-Mime-Type": result.mime_type, "X-Image-Length": str(len(result.image))},
    )
