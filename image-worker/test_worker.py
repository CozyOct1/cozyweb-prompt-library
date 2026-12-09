import io
import random
import struct
import unittest
import zlib
from unittest.mock import patch

from fastapi import HTTPException
from PIL import Image

from worker import MAX_EDGE, MAX_IMAGE_BYTES, MAX_THUMBNAIL_BYTES, prepare_image


def pack(image, format, **options):
    stream = io.BytesIO()
    image.save(stream, format, **options)
    return stream.getvalue()


def noise(width, height, seed):
    return Image.frombytes("RGB", (width, height), random.Random(seed).randbytes(width * height * 3))


class PrepareImageTests(unittest.TestCase):
    def test_large_png_is_compressed_with_bounded_thumbnail(self):
        source = pack(noise(2400, 900, 1), "PNG", compress_level=0)
        self.assertGreater(len(source), MAX_IMAGE_BYTES)
        result = prepare_image(source, "image/png")
        self.assertEqual(result.mime_type, "image/webp")
        self.assertLessEqual(len(result.image), MAX_IMAGE_BYTES)
        self.assertLessEqual(len(result.thumbnail), MAX_THUMBNAIL_BYTES)
        with Image.open(io.BytesIO(result.image)) as image, Image.open(io.BytesIO(result.thumbnail)) as thumb:
            self.assertEqual(image.size, (2400, 900))
            self.assertEqual(thumb.format, "WEBP")
            self.assertEqual(thumb.size, (480, 180))

    def test_compact_image_is_kept_byte_for_byte(self):
        source = pack(Image.new("RGB", (40, 30), "teal"), "PNG")
        prepared = prepare_image(source, "image/png")
        self.assertEqual(prepared.image, source)
        self.assertEqual(prepared.mime_type, "image/png")

    def test_resized_transparent_png_keeps_alpha(self):
        image = Image.new("RGBA", (3200, 80), (64, 80, 96, 100))
        prepared = prepare_image(pack(image, "PNG"), "image/png")
        with Image.open(io.BytesIO(prepared.image)) as transformed:
            self.assertEqual(transformed.width, MAX_EDGE)
            self.assertEqual(transformed.getchannel("A").getextrema(), (100, 100))

    def test_resized_jpeg_has_correct_exif_orientation(self):
        image = Image.new("RGB", (3000, 90), "teal")
        image.getexif()[274] = 6
        source = pack(image, "JPEG", exif=image.getexif())
        result = prepare_image(source, "image/jpeg")
        with Image.open(io.BytesIO(result.image)) as transformed, Image.open(io.BytesIO(result.thumbnail)) as thumb:
            self.assertEqual(transformed.height, MAX_EDGE)
            self.assertNotIn(274, transformed.getexif())
            self.assertEqual(thumb.height, 480)

    def test_small_gif_retains_all_original_bytes(self):
        first = Image.new("RGB", (100, 100), "red")
        second = Image.new("RGB", (100, 100), "blue")
        source = pack(first, "GIF", save_all=True, append_images=[second], duration=[110, 140], loop=0)
        self.assertEqual(prepare_image(source, "image/gif").image, source)

    def test_over_budget_animation_is_rejected_instead_of_flattened(self):
        first = Image.new("RGB", (100, 100), "red")
        second = Image.new("RGB", (100, 100), "blue")
        source = pack(first, "GIF", save_all=True, append_images=[second], duration=100)
        with patch("worker.MAX_ANIMATION_FRAMES", 1), self.assertRaises(HTTPException) as error:
            prepare_image(source, "image/gif")
        self.assertEqual(error.exception.status_code, 413)
        self.assertIn("动图", error.exception.detail)

    def test_large_animation_keeps_playback_frames(self):
        frames = [noise(900, 900, index) for index in range(3)]
        source = pack(frames[0], "PNG", save_all=True, append_images=frames[1:],
                      duration=[110, 140, 150], loop=2, compress_level=0)
        self.assertGreater(len(source), MAX_IMAGE_BYTES)
        prepared = prepare_image(source, "image/png")
        self.assertEqual(prepared.mime_type, "image/webp")
        self.assertLessEqual(len(prepared.image), MAX_IMAGE_BYTES)
        with Image.open(io.BytesIO(prepared.image)) as result:
            self.assertEqual(result.n_frames, 3)
            self.assertEqual(result.info["loop"], 2)
            durations = []
            for frame in range(result.n_frames):
                result.seek(frame)
                result.load()
                durations.append(result.info["duration"])
            self.assertEqual(durations, [110, 140, 150])

    def test_pixel_limit_is_checked_from_header(self):
        ihdr = b"IHDR" + struct.pack(">IIBBBBB", 6000, 4001, 8, 2, 0, 0, 0)
        oversized = b"\x89PNG\r\n\x1a\n" + struct.pack(">I", 13) + ihdr + struct.pack(">I", zlib.crc32(ihdr))
        oversized += b"\x00\x00\x00\x00IDAT"
        with self.assertRaises(HTTPException) as error:
            prepare_image(oversized, "image/png")
        self.assertEqual(error.exception.status_code, 413)


if __name__ == "__main__":
    unittest.main()
