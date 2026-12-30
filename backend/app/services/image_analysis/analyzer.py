"""Image analysis engine for genuine measurable classification and recommendations."""

from __future__ import annotations

from typing import Dict, List, Optional, Tuple

import numpy as np
from PIL import Image

from app.schemas.api_schemas import ConversionMode, ImageAnalysisResult


def _rgb_to_hex(rgb: Tuple[int, int, int]) -> str:
    return f"#{rgb[0]:02x}{rgb[1]:02x}{rgb[2]:02x}".upper()


def _extract_dominant_colors(rgb: np.ndarray, alpha: np.ndarray, max_colors: int = 8) -> List[Dict[str, object]]:
    visible = alpha > 24
    if not np.any(visible):
        return []
    pixels = rgb[visible]
    total = len(pixels)
    # Sample up to 25,000 pixels for fast clustering
    if total > 25000:
        idx = np.linspace(0, total - 1, 25000, dtype=np.int64)
        sample = pixels[idx]
    else:
        sample = pixels

    # Quantize slightly via Pillow median cut for speed & stability
    sample_h = max(1, int(np.sqrt(len(sample))))
    needed = sample_h * sample_h
    if len(sample) < needed:
        pad = sample[np.arange(needed - len(sample)) % len(sample)]
        sample = np.vstack([sample, pad])
    else:
        sample = sample[:needed]
    pil_sample = Image.fromarray(sample.reshape(sample_h, sample_h, 3).astype(np.uint8), mode="RGB")
    quant = pil_sample.quantize(colors=max_colors, method=Image.Quantize.MEDIANCUT)
    palette = quant.getpalette() or []
    counts = np.bincount(np.asarray(quant).ravel(), minlength=max_colors)
    total_q = max(1, int(counts.sum()))

    results: List[Dict[str, object]] = []
    order = np.argsort(counts)[::-1]
    for idx in order:
        c = int(counts[idx])
        if c == 0:
            continue
        r, g, b = palette[idx * 3], palette[idx * 3 + 1], palette[idx * 3 + 2]
        pct = round((c / total_q) * 100.0, 2)
        if pct < 0.3 and len(results) >= 3:
            continue
        results.append({"hex": _rgb_to_hex((r, g, b)), "rgb": [int(r), int(g), int(b)], "percentage": pct})
    return results


def _detect_background(rgb: np.ndarray, alpha: np.ndarray) -> Tuple[bool, Optional[str]]:
    h, w, _ = rgb.shape
    if h < 4 or w < 4:
        return False, None
    border_alpha = np.concatenate([alpha[0, :], alpha[-1, :], alpha[:, 0], alpha[:, -1]])
    if np.mean(border_alpha < 24) > 0.5:
        return True, None  # Transparent background

    border_rgb = np.vstack([rgb[0, :, :], rgb[-1, :, :], rgb[:, 0, :], rgb[:, -1, :]]).astype(np.float32)
    median_col = np.median(border_rgb, axis=0)
    dists = np.linalg.norm(border_rgb - median_col, axis=1)
    if np.mean(dists < 22.0) > 0.72:
        med_int = (int(round(median_col[0])), int(round(median_col[1])), int(round(median_col[2])))
        return True, _rgb_to_hex(med_int)
    return False, None


def analyze_image(image: Image.Image, meta: Dict[str, object]) -> ImageAnalysisResult:
    """Measure real image characteristics and classify artwork type."""
    rgba = np.asarray(image.convert("RGBA"))
    h, w, _ = rgba.shape

    # Downsample for fast analysis on huge images
    max_dim = 512
    if max(w, h) > max_dim:
        scale = max_dim / float(max(w, h))
        small_img = image.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.Resampling.BILINEAR)
        arr = np.asarray(small_img.convert("RGBA"))
    else:
        arr = rgba

    rgb = arr[:, :, :3]
    alpha = arr[:, :, 3]
    visible_mask = alpha > 24
    has_transparency = bool(np.any(alpha < 240))

    # Color count estimate on coarse grid (quantized to 5-bit per channel)
    if np.any(visible_mask):
        vis_rgb = rgb[visible_mask]
        quant_rgb = (vis_rgb >> 3).astype(np.uint32)
        packed = (quant_rgb[:, 0] << 10) | (quant_rgb[:, 1] << 5) | quant_rgb[:, 2]
        unique_bins = int(len(np.unique(packed)))
        sat = np.max(vis_rgb, axis=1).astype(np.float32) - np.min(vis_rgb, axis=1).astype(np.float32)
        is_grayscale = bool(np.mean(sat) < 10.0)
        lum = 0.299 * vis_rgb[:, 0] + 0.587 * vis_rgb[:, 1] + 0.114 * vis_rgb[:, 2]
        extreme_ratio = float(np.mean((lum < 45) | (lum > 210)))
        is_binary = bool(is_grayscale and extreme_ratio > 0.88 and unique_bins <= 64)
    else:
        unique_bins = 0
        is_grayscale = True
        is_binary = True

    # Edge density via Sobel-like finite difference magnitude
    gray = (0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]).astype(np.float32)
    gx = np.abs(np.diff(gray, axis=1))
    gy = np.abs(np.diff(gray, axis=0))
    mag = np.sqrt(gx[:-1, :] ** 2 + gy[:, :-1] ** 2) if (gray.shape[0] > 1 and gray.shape[1] > 1) else np.zeros((1, 1))
    edge_density = float(np.mean(mag > 28.0))

    # High-frequency noise estimate (Laplacian variance proxy)
    if gray.shape[0] > 2 and gray.shape[1] > 2:
        lap = (
            -4.0 * gray[1:-1, 1:-1]
            + gray[:-2, 1:-1]
            + gray[2:, 1:-1]
            + gray[1:-1, :-2]
            + gray[1:-1, 2:]
        )
        # Robust median absolute deviation estimate
        noise_level = float(np.clip(np.median(np.abs(lap)) / 20.0, 0.0, 1.0))
    else:
        noise_level = 0.0

    # Overall complexity score (0..1)
    color_factor = min(1.0, unique_bins / 1200.0)
    complexity_score = float(np.clip(0.5 * color_factor + 0.35 * min(1.0, edge_density * 4.0) + 0.15 * noise_level, 0.0, 1.0))

    has_solid_bg, bg_hex = _detect_background(rgb, alpha)
    dominant_colors = _extract_dominant_colors(rgb, alpha, max_colors=8)

    # Classification & recommendation based on measurable metrics
    if is_binary and has_solid_bg and edge_density < 0.18:
        classification = "Signature / Line Art"
        rec_mode: ConversionMode = "logo_precision"
        reason = "High-contrast monochrome artwork detected; sharp geometry and clean curve tracing recommended."
    elif is_grayscale and unique_bins < 180:
        classification = "Black & White Artwork"
        rec_mode = "logo_precision"
        reason = "Limited monochrome tonal range detected; crisp outlines preserve fine detail."
    elif (unique_bins <= 220 and (has_transparency or has_solid_bg)) or (
        unique_bins <= 350 and max(w, h) <= 1024 and len(dominant_colors) <= 6
    ):
        classification = "Logo / Icon"
        rec_mode = "logo_precision"
        reason = "Compact colour palette and distinct boundaries indicate a logo or icon."
    elif unique_bins <= 900:
        classification = "Illustration"
        rec_mode = "high_quality"
        reason = "Moderate colour distribution suits balanced Bézier curve fitting."
    elif unique_bins > 1400 and complexity_score > 0.62:
        classification = "Photograph"
        rec_mode = "ultra_precision"
        reason = "Rich continuous tones detected; high colour density preserves natural shading."
    else:
        classification = "Complex Multicolour Artwork"
        rec_mode = "high_quality"
        reason = "Detailed multicolour image detected; balanced mode keeps paths clean and accurate."

    return ImageAnalysisResult(
        width=int(meta["width"]),
        height=int(meta["height"]),
        megapixels=float(meta["megapixels"]),
        format=str(meta["format"]),
        has_alpha=has_transparency,
        frame_count=int(meta.get("frame_count", 1)),
        is_animated=bool(meta.get("is_animated", False)),
        byte_size=int(meta["byte_size"]),
        estimated_colors=unique_bins,
        edge_density=round(edge_density, 4),
        noise_level=round(noise_level, 4),
        complexity_score=round(complexity_score, 4),
        is_grayscale=is_grayscale,
        is_binary=is_binary,
        has_solid_background=has_solid_bg,
        background_color=bg_hex,
        dominant_colors=dominant_colors,
        classification=classification,
        recommended_mode=rec_mode,
        recommended_reason=reason,
    )
