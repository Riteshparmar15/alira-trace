"""Configurable image preprocessing pipeline preserving transparency and original data."""

from __future__ import annotations

from collections import deque

import numpy as np
from PIL import Image, ImageEnhance, ImageFilter, ImageOps

from app.schemas.api_schemas import ConversionSettings


def _remove_connected_background(rgba: np.ndarray, tolerance: int) -> np.ndarray:
    """Flood-fill remove solid background connected to image borders using colour distance."""
    h, w, _ = rgba.shape
    if h < 2 or w < 2:
        return rgba

    out = rgba.copy()
    rgb = out[:, :, :3].astype(np.float32)

    # Sample border pixels to estimate dominant background color
    border = np.vstack([rgb[0, :, :], rgb[-1, :, :], rgb[:, 0, :], rgb[:, -1, :]])
    bg_color = np.median(border, axis=0)
    tol_sq = float(tolerance * tolerance * 3.0)

    diff = rgb - bg_color
    dist_sq = np.sum(diff * diff, axis=2)
    is_bg_candidate = dist_sq <= tol_sq

    visited = np.zeros((h, w), dtype=bool)
    queue: deque[tuple[int, int]] = deque()

    # Seed from all four edges
    for x in range(w):
        if is_bg_candidate[0, x] and not visited[0, x]:
            visited[0, x] = True
            queue.append((0, x))
        if is_bg_candidate[h - 1, x] and not visited[h - 1, x]:
            visited[h - 1, x] = True
            queue.append((h - 1, x))
    for y in range(h):
        if is_bg_candidate[y, 0] and not visited[y, 0]:
            visited[y, 0] = True
            queue.append((y, 0))
        if is_bg_candidate[y, w - 1] and not visited[y, w - 1]:
            visited[y, w - 1] = True
            queue.append((y, w - 1))

    while queue:
        cy, cx = queue.popleft()
        out[cy, cx, 3] = 0
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and not visited[ny, nx] and is_bg_candidate[ny, nx]:
                visited[ny, nx] = True
                queue.append((ny, nx))

    return out


def preprocess_image(source_img: Image.Image, cfg: ConversionSettings) -> Image.Image:
    """Apply non-destructive preprocessing adjustments before vector tracing."""
    img = source_img.convert("RGBA").copy()
    rgb, alpha = img.convert("RGB"), img.split()[3]

    # Brightness (-100..100 -> factor 0.2..1.8)
    if abs(cfg.brightness) > 0.5:
        factor = max(0.1, 1.0 + (cfg.brightness / 100.0) * 0.8)
        rgb = ImageEnhance.Brightness(rgb).enhance(factor)

    # Contrast (-100..100 -> factor 0.2..2.2)
    if abs(cfg.contrast) > 0.5:
        factor = max(0.1, 1.0 + (cfg.contrast / 100.0) * 1.0)
        rgb = ImageEnhance.Contrast(rgb).enhance(factor)

    # Sharpness (-100..100 -> factor 0.0..3.0)
    if abs(cfg.sharpness) > 0.5:
        factor = max(0.0, 1.0 + (cfg.sharpness / 100.0) * 2.0)
        rgb = ImageEnhance.Sharpness(rgb).enhance(factor)

    # Denoise (0..10)
    if cfg.denoise > 0:
        try:
            import cv2  # type: ignore

            arr_rgb = np.asarray(rgb)
            # Bilateral filter preserves crisp logo edges while smoothing compression noise
            d = 5 if cfg.denoise <= 5 else 7
            sigma = 15 + cfg.denoise * 10
            filtered = cv2.bilateralFilter(arr_rgb, d=d, sigmaColor=sigma, sigmaSpace=sigma)
            rgb = Image.fromarray(filtered, mode="RGB")
        except ImportError:
            k = 3 if cfg.denoise <= 5 else 5
            rgb = rgb.filter(ImageFilter.MedianFilter(size=k))

    if cfg.invert_colors:
        rgb = ImageOps.invert(rgb)

    rgba_img = Image.merge("RGBA", (*rgb.split(), alpha))

    if cfg.remove_background:
        rgba_arr = np.asarray(rgba_img)
        cleaned = _remove_connected_background(rgba_arr, cfg.bg_tolerance)
        rgba_img = Image.fromarray(cleaned, mode="RGBA")

    return rgba_img
