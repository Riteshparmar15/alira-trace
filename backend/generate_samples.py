"""Generate high-resolution test images including a brushed silver metallic emblem to benchmark ALIRA TRACE."""

from __future__ import annotations

import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

OUT_DIR = Path(__file__).resolve().parents[1] / "sample-images"


def _make_brushed_silver_emblem(size: int = 1024) -> Image.Image:
    """Create a realistic transparent PNG metallic chrome ring + 3 stacked isometric diamonds."""
    ss = 2  # 2x supersampling for clean anti-aliased edges
    S = size * ss
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
    cx = cy = S / 2.0
    dx = xx - cx
    dy = yy - cy
    dist = np.sqrt(dx * dx + dy * dy)
    angle = np.arctan2(dy, dx)

    rgba = np.zeros((S, S, 4), dtype=np.uint8)

    # Outer metallic chrome ring (with diagonal chrome specular highlights)
    r_outer = S * 0.41
    r_inner = S * 0.375
    ring_mask = (dist <= r_outer) & (dist >= r_inner)
    # Anti-aliased alpha for outer and inner edge
    aa_out = np.clip((r_outer + 0.5 - dist) / 1.5, 0.0, 1.0)
    aa_in = np.clip((dist - (r_inner - 0.5)) / 1.5, 0.0, 1.0)
    ring_alpha = aa_out * aa_in

    # Chrome lighting: bright specular bands at 4 angles (classic brushed metal ring)
    sheen = (
        0.48
        + 0.42 * np.cos(2.0 * angle + 0.85)
        + 0.14 * np.cos(4.0 * angle - 0.4)
        + 0.08 * np.sin((dx + dy) / (S * 0.12))
    )
    sheen = np.clip(sheen, 0.06, 1.0)
    ring_val = np.clip((sheen ** 0.9) * 255.0, 18, 252).astype(np.uint8)
    for c in range(3):
        rgba[:, :, c] = np.where(ring_alpha > 0.01, ring_val, rgba[:, :, c])
    rgba[:, :, 3] = np.maximum(rgba[:, :, 3], (ring_alpha * 255.0).astype(np.uint8))

    # Helper to draw supersampled rounded isometric diamond / chevron with metallic linear gradient
    def draw_diamond(cy_offset: float, half_w: float, half_h: float, corner_r: float, grad_fn):
        mask_img = Image.new("L", (S, S), 0)
        md = ImageDraw.Draw(mask_img)
        c_y = cy + cy_offset * S
        pts = [
            (cx, c_y - half_h * S),
            (cx + half_w * S, c_y),
            (cx, c_y + half_h * S),
            (cx - half_w * S, c_y),
        ]
        md.polygon(pts, fill=255)
        # Soft fillet by rounding corners with thick stroke
        if corner_r > 0:
            pass
        m = np.asarray(mask_img, dtype=np.float32) / 255.0
        return m, grad_fn(xx / S, yy / S)

    # Stacked isometric layers (bottom to top, with small gap cut between layers)
    def make_chevron_mask(cy_offset: float, half_w: float, half_h: float, thickness: float) -> np.ndarray:
        outer = Image.new("L", (S, S), 0)
        inner = Image.new("L", (S, S), 0)
        od = ImageDraw.Draw(outer)
        ind = ImageDraw.Draw(inner)
        c_y = cy + cy_offset * S
        od.polygon([
            (cx, c_y - half_h * S),
            (cx + half_w * S, c_y),
            (cx, c_y + half_h * S),
            (cx - half_w * S, c_y),
        ], fill=255)
        cut_y = c_y - thickness * S
        ind.polygon([
            (cx, cut_y - half_h * S),
            (cx + half_w * S * 1.05, cut_y),
            (cx, cut_y + half_h * S),
            (cx - half_w * S * 1.05, cut_y),
        ], fill=255)
        mo = np.asarray(outer, dtype=np.float32) / 255.0
        mi = np.asarray(inner, dtype=np.float32) / 255.0
        return np.clip(mo - mi, 0.0, 1.0)

    def composite_layer(mask: np.ndarray, val: np.ndarray):
        a = mask
        rgb = np.clip(val * 255.0, 12, 252)
        src_a = a[..., None]
        dst_a = (rgba[:, :, 3:4].astype(np.float32) / 255.0)
        out_a = src_a + dst_a * (1.0 - src_a)
        safe_a = np.where(out_a > 1e-5, out_a, 1.0)
        dst_rgb = rgba[:, :, :3].astype(np.float32)
        src_rgb = np.repeat(rgb[..., None], 3, axis=2)
        out_rgb = (src_rgb * src_a + dst_rgb * dst_a * (1.0 - src_a)) / safe_a
        rgba[:, :, :3] = np.clip(out_rgb, 0, 255).astype(np.uint8)
        rgba[:, :, 3] = np.clip(out_a[:, :, 0] * 255.0, 0, 255).astype(np.uint8)

    # Bottom bevel chevron
    m_bot = make_chevron_mask(0.115, 0.23, 0.125, 0.045)
    g_bot = np.clip(0.32 + 0.58 * np.abs((xx / S - 0.5) * 2.1) + 0.12 * ((yy / S - 0.5) * 2.0), 0.15, 0.96)
    # Left side brighter than right side for metallic 3D shading
    g_bot = np.clip(0.55 + 0.42 * np.cos(((xx / S - 0.34) * 3.8)) - 0.2 * (xx / S - 0.5), 0.15, 0.95)
    composite_layer(m_bot, g_bot)

    # Middle bevel chevron
    m_mid = make_chevron_mask(0.032, 0.23, 0.125, 0.045)
    g_mid = np.clip(0.52 + 0.40 * np.cos(((xx / S - 0.65) * 3.6)) + 0.15 * (xx / S - 0.5), 0.18, 0.98)
    composite_layer(m_mid, g_mid)

    # Top full diamond face with smooth diagonal brushed metallic sheen
    m_top, g_top = draw_diamond(
        -0.075,
        0.23,
        0.13,
        0.015,
        lambda ux, uy: np.clip(
            0.35
            + 0.48 * np.exp(-((ux - 0.52 + (uy - 0.42) * 0.8) ** 2) / 0.018)
            + 0.24 * (1.0 - np.abs(ux - 0.44) * 2.0)
            - 0.18 * (uy - 0.42) * 2.5,
            0.22,
            0.99,
        ),
    )
    composite_layer(m_top, g_top)

    img_ss = Image.fromarray(rgba, mode="RGBA")
    return img_ss.resize((size, size), Image.Resampling.LANCZOS)


def create_samples(out_dir: Path = OUT_DIR) -> list[Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    created: list[Path] = []

    # 1. Transparent PNG Geometric Logo (Violet + Midnight A-mark)
    img = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([32, 32, 480, 480], radius=108, fill=(9, 9, 11, 255))
    d.polygon([(256, 98), (112, 396), (174, 396), (256, 224), (338, 396), (400, 396)], fill=(99, 91, 255, 255))
    d.ellipse([220, 290, 292, 362], fill=(139, 92, 246, 255))
    d.ellipse([240, 310, 272, 342], fill=(255, 255, 255, 255))
    p = out_dir / "sample-logo-transparent.png"
    img.save(p)
    created.append(p)

    # 2. Brushed Silver Metallic Emblem (Gradient + Chrome Ring Benchmark!)
    emblem = _make_brushed_silver_emblem(1024)
    p = out_dir / "sample-metallic-emblem.png"
    emblem.save(p)
    created.append(p)

    # 3. Multicolour Brand Badge
    img = Image.new("RGBA", (512, 512), (250, 250, 250, 255))
    d = ImageDraw.Draw(img)
    d.ellipse([48, 48, 464, 464], fill=(24, 24, 27, 255))
    d.ellipse([78, 78, 434, 434], fill=(99, 91, 255, 255))
    d.pieslice([104, 104, 408, 408], start=0, end=120, fill=(22, 163, 74, 255))
    d.pieslice([104, 104, 408, 408], start=120, end=240, fill=(245, 158, 11, 255))
    d.pieslice([104, 104, 408, 408], start=240, end=360, fill=(139, 92, 246, 255))
    d.ellipse([168, 168, 344, 344], fill=(255, 255, 255, 255))
    d.polygon([(256, 200), (308, 292), (204, 292)], fill=(9, 9, 11, 255))
    p = out_dir / "sample-badge-multicolor.png"
    img.save(p)
    created.append(p)

    # 4. Handwritten-style Signature (Monochrome on white)
    img = Image.new("RGBA", (640, 280), (255, 255, 255, 255))
    d = ImageDraw.Draw(img)
    pts = []
    for i in range(180):
        t = i / 179.0
        x = 50 + t * 540
        y = 140 + math.sin(t * math.pi * 6.5) * 48 * (1.0 - 0.55 * t) - math.cos(t * math.pi * 3.0) * 18
        pts.append((x, y))
    d.line(pts, fill=(18, 18, 22, 255), width=8, joint="curve")
    pts2 = [(90 + i * 4.5, 205 + math.sin(i * 0.05) * 8) for i in range(96)]
    d.line(pts2, fill=(18, 18, 22, 255), width=5, joint="curve")
    p = out_dir / "sample-signature.png"
    img.save(p)
    created.append(p)

    # 5. Minimal Sunset Landscape Illustration (JPG-style opaque artwork)
    img = Image.new("RGB", (600, 400), (28, 25, 58))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 600, 260], fill=(99, 91, 255))
    d.rectangle([0, 120, 600, 260], fill=(139, 92, 246))
    d.ellipse([210, 90, 390, 270], fill=(245, 158, 11))
    d.ellipse([235, 115, 365, 245], fill=(253, 224, 71))
    d.polygon([(0, 300), (140, 190), (290, 300)], fill=(39, 39, 52))
    d.polygon([(200, 300), (380, 165), (560, 300)], fill=(24, 24, 34))
    d.polygon([(440, 300), (540, 220), (600, 270), (600, 300)], fill=(15, 15, 22))
    d.rectangle([0, 300, 600, 400], fill=(9, 9, 11))
    d.ellipse([215, 315, 385, 330], fill=(245, 158, 11))
    d.ellipse([240, 342, 360, 353], fill=(139, 92, 246))
    p = out_dir / "sample-illustration.jpg"
    img.save(p, quality=92)
    created.append(p)

    # 6. Smooth Gradient App Icon (tests linear + radial gradients!)
    S = 512
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S
    rgba = np.zeros((S, S, 4), dtype=np.uint8)
    mask_img = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask_img).rounded_rectangle([32, 32, 480, 480], radius=112, fill=255)
    m = np.asarray(mask_img)
    t = np.clip((xx * 0.7 + yy * 0.7) / 1.4, 0, 1)
    rgba[:, :, 0] = np.clip((99 + (236 - 99) * t), 0, 255).astype(np.uint8)
    rgba[:, :, 1] = np.clip((91 + (72 - 91) * t), 0, 255).astype(np.uint8)
    rgba[:, :, 2] = np.clip((255 + (153 - 255) * t), 0, 255).astype(np.uint8)
    rgba[:, :, 3] = m
    icon = Image.fromarray(rgba, mode="RGBA")
    idraw = ImageDraw.Draw(icon)
    idraw.ellipse([156, 156, 356, 356], fill=(255, 255, 255, 255))
    idraw.polygon([(256, 200), (312, 300), (200, 300)], fill=(99, 91, 255, 255))
    p = out_dir / "sample-gradient-icon.png"
    icon.save(p)
    created.append(p)

    return created


if __name__ == "__main__":
    files = create_samples()
    for f in files:
        print("Generated:", f)
