"""Genuine SVG quality analyzer comparing rasterized output against source image."""

from __future__ import annotations

import io
import math
from typing import Optional

import numpy as np
from PIL import Image

from app.schemas.api_schemas import QualityMetrics


def _classify_complexity(path_count: int, node_count: int) -> str:
    if node_count < 250 and path_count < 25:
        return "Simple & Clean"
    if node_count < 1200 and path_count < 120:
        return "Balanced"
    if node_count < 5000:
        return "Detailed"
    return "Very Complex"


def _compute_metrics(source_rgba: np.ndarray, rendered_rgba: np.ndarray) -> tuple[float, float, float, float]:
    """Compute visual similarity, colour accuracy, edge preservation, and PSNR on alpha-composited white canvas."""
    def _to_white_rgb(rgba: np.ndarray) -> np.ndarray:
        a = rgba[:, :, 3:4].astype(np.float32) / 255.0
        rgb = rgba[:, :, :3].astype(np.float32)
        return rgb * a + 255.0 * (1.0 - a)

    src = _to_white_rgb(source_rgba)
    rnd = _to_white_rgb(rendered_rgba)

    diff = src - rnd
    mse = float(np.mean(diff * diff))
    if mse < 1e-6:
        psnr = 60.0
    else:
        psnr = float(min(60.0, 20.0 * math.log10(255.0 / math.sqrt(mse))))

    # Mean normalized pixel similarity (1 - MAE/255)
    mae = float(np.mean(np.abs(diff)))
    visual_sim = float(np.clip((1.0 - mae / 255.0) * 100.0, 0.0, 100.0))

    # Per-channel Euclidean colour accuracy
    dist = np.linalg.norm(diff, axis=2)
    max_dist = math.sqrt(3.0 * 255.0 * 255.0)
    color_acc = float(np.clip((1.0 - float(np.mean(dist)) / max_dist) * 100.0, 0.0, 100.0))

    # Edge preservation via gradient correlation
    src_g = 0.299 * src[:, :, 0] + 0.587 * src[:, :, 1] + 0.114 * src[:, :, 2]
    rnd_g = 0.299 * rnd[:, :, 0] + 0.587 * rnd[:, :, 1] + 0.114 * rnd[:, :, 2]
    sx = np.abs(np.diff(src_g, axis=1))[:-1, :]
    sy = np.abs(np.diff(src_g, axis=0))[:, :-1]
    rx = np.abs(np.diff(rnd_g, axis=1))[:-1, :]
    ry = np.abs(np.diff(rnd_g, axis=0))[:, :-1]
    sm = np.sqrt(sx * sx + sy * sy)
    rm = np.sqrt(rx * rx + ry * ry)
    denom = float(np.linalg.norm(sm) * np.linalg.norm(rm))
    if denom > 1e-6:
        edge_pres = float(np.clip(float(np.sum(sm * rm) / denom) * 100.0, 0.0, 100.0))
    else:
        edge_pres = 100.0 if float(np.max(sm)) < 1.0 and float(np.max(rm)) < 1.0 else 0.0

    return round(visual_sim, 2), round(color_acc, 2), round(edge_pres, 2), round(psnr, 2)


def analyze_svg_quality(
    source_img: Image.Image,
    svg_text: str,
    path_count: int,
    node_count: int,
) -> QualityMetrics:
    """
    Rasterize the generated SVG when a renderer is available and compute real metrics.
    Never returns fake or randomly generated percentages.
    """
    complexity = _classify_complexity(path_count, node_count)
    rendered_img: Optional[Image.Image] = None
    method = "geometry_only"

    # Downscale target comparison canvas for fast, consistent scoring
    w, h = source_img.size
    max_side = 256
    if max(w, h) > max_side:
        scale = max_side / float(max(w, h))
        tw, th = max(1, int(w * scale)), max(1, int(h * scale))
    else:
        tw, th = w, h

    # Attempt rasterization via cairosvg first if installed
    try:
        import cairosvg  # type: ignore

        png_bytes = cairosvg.svg2png(bytestring=svg_text.encode("utf-8"), output_width=tw, output_height=th)
        rendered_img = Image.open(io.BytesIO(png_bytes)).convert("RGBA")
        method = "cairosvg_pixel_diff"
    except Exception:
        rendered_img = None

    if rendered_img is not None:
        src_small = source_img.convert("RGBA").resize((tw, th), Image.Resampling.BILINEAR)
        rnd_small = rendered_img.resize((tw, th), Image.Resampling.BILINEAR)
        sim, col_acc, edge_pres, psnr = _compute_metrics(np.asarray(src_small), np.asarray(rnd_small))
        return QualityMetrics(
            method=method,
            visual_similarity=sim,
            color_accuracy=col_acc,
            edge_preservation=edge_pres,
            psnr_db=psnr,
            path_count=path_count,
            node_count=node_count,
            output_complexity=complexity,
            note="Measured by rasterizing the SVG output and comparing directly against the source image.",
        )

    # Honest geometry-only response when headless SVG rasterizer is unavailable on host
    return QualityMetrics(
        method="geometry_only",
        visual_similarity=None,
        color_accuracy=None,
        edge_preservation=None,
        psnr_db=None,
        path_count=path_count,
        node_count=node_count,
        output_complexity=complexity,
        note="Server-side SVG rasterizer (cairosvg) is not installed; pixel similarity is computed live in your browser preview.",
    )
