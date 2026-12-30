"""Security, file signature validation, and safe XML/SVG utilities."""

from __future__ import annotations

import io
import re
from typing import Dict, List, Optional, Tuple

from PIL import Image, ImageOps

from app.core.config import settings

# Prevent decompression bombs in Pillow
Image.MAX_IMAGE_PIXELS = int(settings.max_decoded_megapixels * 1_000_000)

# Supported formats detected at runtime
SUPPORTED_EXTENSIONS: Dict[str, str] = {
    ".png": "PNG",
    ".jpg": "JPEG",
    ".jpeg": "JPEG",
    ".jfif": "JPEG",
    ".webp": "WEBP",
    ".bmp": "BMP",
    ".gif": "GIF",
    ".tif": "TIFF",
    ".tiff": "TIFF",
    ".ico": "ICO",
    ".ppm": "PPM",
    ".pgm": "PPM",
    ".pbm": "PPM",
    ".tga": "TGA",
    ".psd": "PSD",
}

ALLOWED_MIME_PREFIXES = (
    "image/",
    "application/octet-stream",
)


def detect_optional_decoders() -> List[Dict[str, object]]:
    """Return actual runtime availability of supported image formats."""
    formats: List[Dict[str, object]] = [
        {"extension": "png", "label": "PNG", "mime": "image/png", "available": True, "multi_frame": False},
        {"extension": "jpg", "label": "JPG / JPEG", "mime": "image/jpeg", "available": True, "multi_frame": False},
        {"extension": "webp", "label": "WEBP", "mime": "image/webp", "available": "WEBP" in Image.OPEN, "multi_frame": True},
        {"extension": "bmp", "label": "BMP", "mime": "image/bmp", "available": "BMP" in Image.OPEN, "multi_frame": False},
        {"extension": "gif", "label": "GIF", "mime": "image/gif", "available": "GIF" in Image.OPEN, "multi_frame": True},
        {"extension": "tiff", "label": "TIFF / TIF", "mime": "image/tiff", "available": "TIFF" in Image.OPEN, "multi_frame": True},
        {"extension": "ico", "label": "ICO", "mime": "image/x-icon", "available": "ICO" in Image.OPEN, "multi_frame": False},
        {"extension": "jfif", "label": "JFIF", "mime": "image/jpeg", "available": "JPEG" in Image.OPEN, "multi_frame": False},
        {"extension": "ppm", "label": "PPM / PGM / PBM", "mime": "image/x-portable-pixmap", "available": "PPM" in Image.OPEN, "multi_frame": False},
        {"extension": "tga", "label": "TGA", "mime": "image/x-tga", "available": "TGA" in Image.OPEN, "multi_frame": False},
        {"extension": "psd", "label": "PSD (flattened)", "mime": "image/vnd.adobe.photoshop", "available": "PSD" in Image.OPEN, "multi_frame": False},
    ]

    # Check optional AVIF & HEIC plugins
    avif_ok = False
    try:
        import pillow_avif  # type: ignore  # noqa: F401
        avif_ok = True
    except ImportError:
        avif_ok = "AVIF" in Image.OPEN
    formats.append(
        {"extension": "avif", "label": "AVIF", "mime": "image/avif", "available": avif_ok, "multi_frame": False}
    )

    heif_ok = False
    try:
        import pillow_heif  # type: ignore
        pillow_heif.register_heif_opener()
        heif_ok = True
    except ImportError:
        heif_ok = "HEIF" in Image.OPEN
    formats.append(
        {"extension": "heic", "label": "HEIC / HEIF", "mime": "image/heic", "available": heif_ok, "multi_frame": False}
    )

    return formats


def validate_magic_bytes(data: bytes) -> Optional[str]:
    """Basic file signature verification for common image formats."""
    if len(data) < 12:
        return None
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "PNG"
    if data.startswith(b"\xff\xd8\xff"):
        return "JPEG"
    if data.startswith(b"GIF87a") or data.startswith(b"GIF89a"):
        return "GIF"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "WEBP"
    if data.startswith(b"BM"):
        return "BMP"
    if data.startswith(b"II*\x00") or data.startswith(b"MM\x00*"):
        return "TIFF"
    if data.startswith(b"\x00\x00\x01\x00"):
        return "ICO"
    if data.startswith(b"8BPS"):
        return "PSD"
    if data[:2] in (b"P1", b"P2", b"P3", b"P4", b"P5", b"P6"):
        return "PPM"
    if data[4:8] == b"ftyp":
        brand = data[8:12]
        if brand in (b"avif", b"avis"):
            return "AVIF"
        if brand in (b"heic", b"heix", b"hevc", b"mif1", b"msf1"):
            return "HEIF"
    # Fallback to Pillow header inspection (handles TGA and variants)
    return None


def safe_open_image(data: bytes, frame_index: int = 0) -> Tuple[Image.Image, Dict[str, object]]:
    """Safely validate size, decode image bytes, check pixel limits, return RGBA Image and metadata."""
    if not data:
        raise ValueError("Uploaded file is empty.")
    if len(data) > settings.max_file_size_bytes:
        max_mb = settings.max_file_size_bytes // (1024 * 1024)
        raise ValueError(f"File exceeds maximum allowed size of {max_mb} MB.")

    detected_sig = validate_magic_bytes(data)

    try:
        with Image.open(io.BytesIO(data)) as img:
            img.verify()
    except Image.DecompressionBombError as exc:
        raise ValueError("Image exceeds maximum allowed decoded pixel limit.") from exc
    except Exception as exc:
        raise ValueError(f"Invalid or corrupted image file: {exc}") from exc

    with Image.open(io.BytesIO(data)) as img:
        n_frames = getattr(img, "n_frames", 1)
        is_animated = getattr(img, "is_animated", False)
        clamped_frame = max(0, min(frame_index, n_frames - 1))
        if n_frames > 1:
            img.seek(clamped_frame)

        fmt = img.format or detected_sig or "UNKNOWN"
        mode = img.mode
        has_alpha = mode in ("RGBA", "LA", "PA") or (mode == "P" and "transparency" in img.info)

        # Apply EXIF orientation so rotated JPEGs/HEICs match how browsers display them!
        if n_frames == 1:
            try:
                img = ImageOps.exif_transpose(img)
            except Exception:
                pass

        width, height = img.size
        megapixels = (width * height) / 1_000_000.0
        if megapixels > settings.max_decoded_megapixels:
            raise ValueError(
                f"Image resolution ({megapixels:.1f} MP) exceeds maximum of {settings.max_decoded_megapixels:.0f} MP."
            )
        if width < 1 or height < 1:
            raise ValueError("Image dimensions are invalid.")

        # Convert to RGBA for uniform processing pipeline while preserving transparency
        rgba = img.convert("RGBA")
        # Copy out so underlying stream closes cleanly
        result_img = rgba.copy()

    meta: Dict[str, object] = {
        "width": width,
        "height": height,
        "megapixels": round(megapixels, 3),
        "format": fmt,
        "original_mode": mode,
        "has_alpha": has_alpha,
        "frame_count": n_frames,
        "is_animated": is_animated,
        "selected_frame": clamped_frame,
        "byte_size": len(data),
    }
    return result_img, meta


_SAFE_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{4,64}$")


def validate_resource_id(resource_id: str) -> str:
    """Validate UUID / safe alphanumeric IDs to prevent path traversal."""
    if not _SAFE_ID_RE.match(resource_id):
        raise ValueError("Invalid resource identifier.")
    return resource_id
