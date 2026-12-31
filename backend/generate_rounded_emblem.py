"""Create a challenging rounded-corner brushed-silver isometric emblem benchmark matching real-world chrome logos."""

from __future__ import annotations

from pathlib import Path

import cv2  # type: ignore
import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parents[1] / "sample-images" / "sample-metallic-rounded.png"


def _rounded_diamond_mask(S: int, cy_off: float, hw: float, hh: float, corner_r: float) -> np.ndarray:
    m = np.zeros((S, S), dtype=np.uint8)
    cx = S / 2.0
    cy = S / 2.0 + cy_off * S
    pts = np.array(
        [
            [cx, cy - hh * S],
            [cx + hw * S, cy],
            [cx, cy + hh * S],
            [cx - hw * S, cy],
        ],
        dtype=np.int32,
    )
    cv2.fillConvexPoly(m, pts, 255)
    # Round corners via morphological open + close using circular kernel
    k = max(3, int(round(corner_r * S)) | 1)
    kern = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, kern)
    return m.astype(np.float32) / 255.0


def build() -> None:
    S = 2048  # 2x supersampled
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
    cx = cy = S / 2.0
    dx, dy = xx - cx, yy - cy
    dist = np.sqrt(dx * dx + dy * dy)
    ang = np.arctan2(dy, dx)

    rgba = np.zeros((S, S, 4), dtype=np.float32)

    # Outer brushed chrome ring
    r_out, r_in = S * 0.42, S * 0.388
    ring_a = np.clip((r_out + 1.0 - dist) / 2.0, 0, 1) * np.clip((dist - (r_in - 1.0)) / 2.0, 0, 1)
    sheen = 0.50 + 0.42 * np.cos(2.0 * ang + 0.85) + 0.14 * np.cos(4.0 * ang - 0.35)
    rng = np.random.default_rng(42)
    # Subtle brushed metal micro-texture (tests that engine doesn't produce camo blotches!)
    grain = rng.normal(0, 0.016, size=(S, S)).astype(np.float32)
    grain = cv2.GaussianBlur(grain, (5, 1), 0)
    r_val = np.clip(sheen + grain, 0.08, 0.99) * 255.0
    for c in range(3):
        rgba[:, :, c] = np.where(ring_a > 0, r_val, 0)
    rgba[:, :, 3] = ring_a * 255.0

    def blend(mask: np.ndarray, lum_01: np.ndarray) -> None:
        m = np.clip(mask, 0, 1)
        val = np.clip(lum_01 + grain * 0.7, 0.12, 0.99) * 255.0
        sa = m[..., None]
        da = rgba[:, :, 3:4] / 255.0
        oa = sa + da * (1.0 - sa)
        safe = np.where(oa > 1e-5, oa, 1.0)
        src = np.repeat(val[..., None], 3, axis=2)
        rgba[:, :, :3] = (src * sa + rgba[:, :, :3] * da * (1.0 - sa)) / safe
        rgba[:, :, 3] = oa[:, :, 0] * 255.0

    def chevron(cy_off: float, hw: float, hh: float, gap_shift: float, corner_r: float) -> np.ndarray:
        outer = _rounded_diamond_mask(S, cy_off, hw, hh, corner_r)
        cut = _rounded_diamond_mask(S, cy_off - gap_shift, hw * 1.06, hh, corner_r)
        return np.clip(outer - cut, 0, 1)

    ux, uy = xx / S, yy / S

    # Bottom chevron
    m_bot = chevron(0.115, 0.24, 0.125, 0.044, 0.022)
    g_bot = np.clip(0.54 + 0.36 * np.sin((ux - 0.25) * 6.5) - 0.12 * (ux - 0.5), 0.22, 0.97)
    blend(m_bot, g_bot)

    # Middle chevron
    m_mid = chevron(0.032, 0.24, 0.125, 0.044, 0.022)
    g_mid = np.clip(0.50 + 0.38 * np.cos((ux - 0.62) * 5.2) + 0.12 * (ux - 0.45), 0.24, 0.97)
    blend(m_mid, g_mid)

    # Top full rounded diamond with subtle diagonal brushed chrome sheen + spotlight
    m_top = _rounded_diamond_mask(S, -0.072, 0.24, 0.132, 0.026)
    g_top = np.clip(
        0.48
        + 0.34 * np.exp(-((ux - 0.41) ** 2 + (uy - 0.36) ** 2) / 0.024)
        + 0.22 * np.exp(-((ux - 0.68) ** 2 + (uy - 0.43) ** 2) / 0.018)
        - 0.20 * (uy - 0.38) * 2.1,
        0.30,
        0.98,
    )
    blend(m_top, g_top)

    out_img = Image.fromarray(np.clip(rgba, 0, 255).astype(np.uint8), mode="RGBA").resize(
        (1024, 1024), Image.Resampling.LANCZOS
    )
    OUT.parent.mkdir(parents=True, exist_ok=True)
    out_img.save(OUT)
    print("Generated:", OUT)


if __name__ == "__main__":
    build()
