"""Colour quantization, palette extraction, and SVG colour editing utilities."""

from __future__ import annotations

import re
from typing import Dict, List, Set

import numpy as np
from PIL import Image

from app.schemas.api_schemas import ColorMode

HEX_RE = re.compile(r"#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b")


def normalize_hex(color: str) -> str:
    c = color.strip().upper()
    if not c.startswith("#"):
        return c
    if len(c) == 4:
        return f"#{c[1]*2}{c[2]*2}{c[3]*2}"
    return c


def parse_color_count(color_mode: ColorMode) -> int | None:
    if color_mode in ("2", "4", "8", "16", "32", "64", "128", "256"):
        return int(color_mode)
    return None


def apply_color_mode(rgba_img: Image.Image, color_mode: ColorMode, threshold: int = 128, single_color: str = "#18181B") -> Image.Image:
    """Apply requested colour mode while strictly preserving alpha transparency."""
    img = rgba_img.convert("RGBA")
    arr = np.asarray(img)
    alpha = arr[:, :, 3]

    if color_mode in ("original", "auto"):
        return img

    if color_mode == "grayscale":
        gray = img.convert("L")
        rgb = Image.merge("RGB", (gray, gray, gray))
        return Image.merge("RGBA", (*rgb.split(), Image.fromarray(alpha, mode="L")))

    if color_mode == "bw":
        gray_arr = np.asarray(img.convert("L"))
        binary = np.where(gray_arr < threshold, 0, 255).astype(np.uint8)
        bw_rgb = np.stack([binary, binary, binary], axis=2)
        out = np.dstack([bw_rgb, alpha])
        return Image.fromarray(out, mode="RGBA")

    if color_mode == "single":
        hex_c = normalize_hex(single_color)
        try:
            tr, tg, tb = int(hex_c[1:3], 16), int(hex_c[3:5], 16), int(hex_c[5:7], 16)
        except Exception:
            tr, tg, tb = 24, 24, 27
        gray_arr = np.asarray(img.convert("L"))
        is_fg = gray_arr < threshold
        out = np.zeros_like(arr)
        out[is_fg, 0] = tr
        out[is_fg, 1] = tg
        out[is_fg, 2] = tb
        out[is_fg, 3] = alpha[is_fg]
        return Image.fromarray(out, mode="RGBA")

    n_colors = parse_color_count(color_mode)
    if n_colors is not None:
        rgb_img = img.convert("RGB")
        quant = rgb_img.quantize(colors=n_colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
        q_rgb = quant.convert("RGB")
        return Image.merge("RGBA", (*q_rgb.split(), Image.fromarray(alpha, mode="L")))

    return img


def apply_palette_edits_to_svg(
    svg_text: str,
    replacements: Dict[str, str],
    deleted_colors: List[str],
) -> str:
    """Replace or remove specific fill/stop-color HEX colours in generated SVG markup."""
    if not replacements and not deleted_colors:
        return svg_text

    norm_replace = {normalize_hex(k): normalize_hex(v) for k, v in replacements.items()}
    norm_delete: Set[str] = {normalize_hex(c) for c in deleted_colors}

    # Replace colour tokens inside fill="..." and stop-color="..."
    def _replace_match(match: re.Match[str]) -> str:
        prefix = match.group(1)
        raw = normalize_hex(match.group(2))
        if raw in norm_delete:
            return f'{prefix}transparent"' if "stop-color" in prefix else f'{prefix}none"'
        return f'{prefix}{norm_replace.get(raw, match.group(2))}"'

    updated = re.sub(
        r'((?:fill|stop-color|stroke)=")(#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3}))"',
        _replace_match,
        svg_text,
    )
    if norm_delete:
        # Remove standalone non-clipPath shapes explicitly set to fill="none"
        updated = re.sub(r'<path\b(?![^>]*clip-path)[^>]*\bfill="none"[^>]*/>', "", updated)
    return updated


def extract_svg_palette(svg_text: str) -> List[str]:
    """Return ordered unique HEX colours present in SVG markup."""
    seen: Set[str] = set()
    palette: List[str] = []
    for m in HEX_RE.findall(svg_text):
        norm = normalize_hex(m)
        if norm not in seen:
            seen.add(norm)
            palette.append(norm)
    return palette
