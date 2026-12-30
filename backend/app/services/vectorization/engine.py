"""
Core ALIRA TRACE Unified Precision Vectorization Engine.

Combines:
  1. Automatic image analysis (transparency, background, edges, noise, colour complexity)
  2. Non-destructive preprocessing (brightness, contrast, sharpness, bilateral denoise, BG removal)
  3. Hybrid geometry + gradient reconstruction (exact circle/ring arcs, crisp cubic Bézier outlines,
     multi-stop <linearGradient>, <radialGradient>, and seamless conic chrome rings!)
  4. Full-frame high-precision VTracer 1.1+ cubic Bézier tracing for photos & complex scenes
  5. OpenCV contour fallback if VTracer is unavailable
"""

from __future__ import annotations

import time
from typing import List, Tuple

import numpy as np
from PIL import Image

from app.schemas.api_schemas import ConversionSettings
from app.services.image_analysis.analyzer import analyze_image
from app.services.optimization.optimizer import optimize_svg
from app.services.preprocessing.preprocessor import preprocess_image
from app.services.vectorization.color_utils import apply_color_mode, apply_palette_edits_to_svg
from app.services.vectorization.gradient_engine import HybridOptions, try_hybrid_vectorize
from app.services.vectorization.modes import resolve_effective_settings


def _trace_with_vtracer(rgba_img: Image.Image, cfg: ConversionSettings) -> str:
    """Convert RGBA Pillow image into genuine SVG vector paths using VTracer 1.1+."""
    import vtracer  # type: ignore

    rgba = rgba_img.convert("RGBA")
    width, height = rgba.size
    pixel_bytes = rgba.tobytes()

    is_binary = cfg.color_mode == "bw"
    clustering = "binary" if is_binary else "color-cluster"

    # When in smart_auto, map single unified `detail_level` (1..10) directly to real tracing params
    detail = max(1, min(10, int(cfg.detail_level)))
    if cfg.mode == "smart_auto" and cfg.use_mode_preset:
        filter_speckle = max(1, int(round(9 - detail * 0.8)))          # detail 8 -> 3, detail 10 -> 1
        color_precision = min(8, max(4, int(round(3 + detail * 0.5)))) # detail 8 -> 7, detail 10 -> 8
        layer_difference = max(2, int(round(32 - detail * 3.0)))       # detail 8 -> 8, detail 10 -> 2
        corner_threshold = int(round(70 - detail * 2.8))               # detail 8 -> 48, detail 10 -> 42
        length_threshold = round(max(1.8, 5.2 - detail * 0.34), 1)     # detail 8 -> 2.5, detail 10 -> 1.8
        splice_threshold = int(round(56 - detail * 2.0))
        path_precision = 2 if detail <= 8 else 3
    else:
        filter_speckle = max(0, min(64, int(cfg.filter_speckle)))
        color_precision = max(1, min(8, int(cfg.color_precision)))
        layer_difference = max(1, min(128, int(cfg.layer_difference)))
        corner_threshold = max(0, min(180, int(cfg.corner_threshold)))
        length_threshold = max(1.0, min(16.0, float(cfg.length_threshold)))
        splice_threshold = max(0, min(180, int(cfg.splice_threshold)))
        path_precision = max(0, min(6, int(cfg.path_precision)))

    max_colors = None
    if cfg.color_mode in ("2", "4", "8", "16", "32", "64", "128", "256"):
        max_colors = int(cfg.color_mode)

    vt_config = vtracer.Config(
        clustering=clustering,
        hierarchical=cfg.hierarchical,
        mode=cfg.curve_mode,
        filter_speckle=filter_speckle,
        color_precision=color_precision,
        layer_difference=layer_difference,
        corner_threshold=corner_threshold,
        length_threshold=length_threshold,
        max_iterations=12,
        splice_threshold=splice_threshold,
        path_precision=path_precision,
        max_colors=max_colors,
        optimize=1 if cfg.optimize_svg else 0,
        binary_threshold=max(1, min(254, int(cfg.threshold))),
    )

    svg_str: str = vtracer.convert_pixels(pixel_bytes, width, height, config=vt_config)
    return svg_str


def _trace_with_opencv_fallback(rgba_img: Image.Image, cfg: ConversionSettings) -> str:
    """Fallback genuine polygon/contour vector tracer using OpenCV + color quantization."""
    import cv2  # type: ignore

    arr = np.asarray(rgba_img.convert("RGBA"))
    h, w, _ = arr.shape
    alpha = arr[:, :, 3]

    n_colors = 12 if cfg.color_mode in ("original", "auto") else 16
    if cfg.color_mode == "bw":
        n_colors = 2
    quant = rgba_img.convert("RGB").quantize(colors=n_colors, method=Image.Quantize.MEDIANCUT)
    palette = quant.getpalette() or []
    labels = np.asarray(quant)

    paths: list[str] = []
    min_area = max(4, cfg.filter_speckle * 4)

    for idx in range(n_colors):
        mask = ((labels == idx) & (alpha > 24)).astype(np.uint8) * 255
        if np.count_nonzero(mask) < min_area:
            continue
        contours, hierarchy = cv2.findContours(mask, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
        if not contours or hierarchy is None:
            continue
        r, g, b = palette[idx * 3], palette[idx * 3 + 1], palette[idx * 3 + 2]
        hex_col = f"#{r:02X}{g:02X}{b:02X}"
        eps_factor = 0.002 + (10 - cfg.detail_level) * 0.0012
        d_parts: list[str] = []
        for cnt in contours:
            if cv2.contourArea(cnt) < min_area:
                continue
            approx = cv2.approxPolyDP(cnt, eps_factor * cv2.arcLength(cnt, True), True)
            if len(approx) < 3:
                continue
            pts = approx.reshape(-1, 2)
            cmds = [f"M{pts[0, 0]},{pts[0, 1]}"]
            cmds.extend(f"L{x},{y}" for x, y in pts[1:])
            cmds.append("Z")
            d_parts.append(" ".join(cmds))
        if d_parts:
            paths.append(f'<path d="{" ".join(d_parts)}" fill="{hex_col}" fill-rule="evenodd" />')

    body = "\n  ".join(paths)
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">\n'
        f"  {body}\n"
        f"</svg>"
    )


def vectorize_image(
    source_img: Image.Image,
    meta: dict[str, object],
    requested_settings: ConversionSettings,
) -> Tuple[str, ConversionSettings, int, str, List[str]]:
    """
    Execute the unified ALIRA TRACE vectorization pipeline.
    Returns: (svg_string, effective_settings, processing_time_ms, engine_used, strategies_applied)
    """
    start = time.perf_counter()

    analysis = analyze_image(source_img, meta)
    effective = resolve_effective_settings(requested_settings, analysis)

    preprocessed = preprocess_image(source_img, effective)
    color_processed = apply_color_mode(
        preprocessed,
        color_mode=effective.color_mode,
        threshold=effective.threshold,
        single_color=effective.single_color,
    )

    strategies: List[str] = []
    engine_used = "vtracer_bezier"
    raw_svg: str | None = None

    # Use Hybrid Geometry + Gradient Engine whenever full-color fidelity is requested
    # (automatically snaps exact circles/rings, preserves holes, reconstructs metallic/linear/radial gradients!)
    if (
        effective.color_mode in ("original", "auto")
        and effective.curve_mode == "spline"
        and (effective.reconstruct_gradients or effective.snap_geometry)
    ):
        try:
            hybrid_opts = HybridOptions(
                reconstruct_gradients=effective.reconstruct_gradients,
                snap_geometry=effective.snap_geometry,
                detail=effective.detail_level,
                preserve_solid_bg=not effective.remove_background,
            )
            raw_svg = try_hybrid_vectorize(color_processed, hybrid_opts)
            if raw_svg:
                engine_used = "hybrid_gradient_bezier"
                strategies.append("Clean Shape Extraction")
                if effective.snap_geometry and "A" in raw_svg:
                    strategies.append("Exact Circle/Arc Geometry")
                if "<linearGradient" in raw_svg or "<radialGradient" in raw_svg:
                    strategies.append("Gradient Reconstruction")
                if "<clipPath" in raw_svg:
                    strategies.append("Razor-Sharp Edge Clipping")
                strategies.append("Cubic Bézier Fitting")
        except Exception:
            raw_svg = None

    # Full-frame VTracer Bézier fallback (for photographs, full-bleed artwork, or quantized colour modes)
    if raw_svg is None:
        try:
            raw_svg = _trace_with_vtracer(color_processed, effective)
            engine_used = "vtracer_bezier"
            strategies.append("Full-Frame Cubic Bézier Tracing")
            if effective.color_mode == "bw":
                strategies.append("Binary Ink Thresholding")
            elif effective.color_mode == "single":
                strategies.append("Single-Colour Mask")
            elif effective.color_mode != "original":
                strategies.append(f"Palette Mode ({effective.color_mode})")
            else:
                strategies.append("High-Precision Colour Clustering")
        except ImportError:
            raw_svg = _trace_with_opencv_fallback(color_processed, effective)
            engine_used = "opencv_contour"
            strategies.append("OpenCV Contour Tracing")

    if effective.remove_background:
        strategies.append("Background Removed")

    # Apply user colour replacements / deletions cleanly
    if effective.color_replacements or effective.deleted_colors:
        raw_svg = apply_palette_edits_to_svg(
            raw_svg,
            replacements=effective.color_replacements,
            deleted_colors=effective.deleted_colors,
        )
        strategies.append("Custom Palette Edits")

    width, height = source_img.size
    final_svg = optimize_svg(
        raw_svg,
        default_width=width,
        default_height=height,
        precision=effective.path_precision,
        remove_metadata=effective.remove_metadata,
        minify=effective.minify_svg,
        pretty_print=effective.pretty_print,
        responsive=effective.responsive,
        group_by_color=effective.group_by_color and "<defs>" not in raw_svg,
        output_width=effective.output_width,
        output_height=effective.output_height,
    )

    elapsed_ms = int(round((time.perf_counter() - start) * 1000.0))
    return final_svg, effective, elapsed_ms, engine_used, strategies
