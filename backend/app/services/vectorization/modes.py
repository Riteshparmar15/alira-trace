"""Conversion modes with genuinely distinct vectorization parameters."""

from __future__ import annotations

from typing import Dict, List

from app.schemas.api_schemas import ConversionMode, ConversionSettings, ImageAnalysisResult

MODE_DEFINITIONS: List[Dict[str, object]] = [
    {
        "id": "smart_auto",
        "name": "Smart Auto",
        "description": "Automatically selects optimal parameters based on real image analysis.",
        "badge": "Recommended",
    },
    {
        "id": "high_quality",
        "name": "High Quality",
        "description": "Balanced detail fidelity, smooth Bézier curves, and clean file size.",
        "badge": None,
    },
    {
        "id": "ultra_precision",
        "name": "Ultra Precision",
        "description": "Maximum practical detail preservation with higher colour density.",
        "badge": "Detail",
    },
    {
        "id": "logo_precision",
        "name": "Logo Precision",
        "description": "Sharp corners, clean geometric shapes, and minimal unnecessary nodes.",
        "badge": "Logos",
    },
    {
        "id": "web_optimized",
        "name": "Web Optimized",
        "description": "Compact SVG output with simplified paths for fast web delivery.",
        "badge": "Fast",
    },
    {
        "id": "artistic_vector",
        "name": "Artistic Vector",
        "description": "Bold colour segmentation with smooth stylized curves.",
        "badge": "Creative",
    },
]

MODE_PRESETS: Dict[ConversionMode, Dict[str, object]] = {
    "high_quality": {
        "detail_level": 7,
        "filter_speckle": 4,
        "color_precision": 6,
        "layer_difference": 16,
        "corner_threshold": 60,
        "length_threshold": 4.0,
        "splice_threshold": 45,
        "path_precision": 2,
        "curve_mode": "spline",
        "hierarchical": "stacked",
    },
    "ultra_precision": {
        "detail_level": 10,
        "filter_speckle": 1,
        "color_precision": 8,
        "layer_difference": 6,
        "corner_threshold": 45,
        "length_threshold": 3.0,
        "splice_threshold": 35,
        "path_precision": 3,
        "curve_mode": "spline",
        "hierarchical": "stacked",
    },
    "logo_precision": {
        "detail_level": 8,
        "filter_speckle": 6,
        "color_precision": 6,
        "layer_difference": 24,
        "corner_threshold": 50,
        "length_threshold": 4.0,
        "splice_threshold": 45,
        "path_precision": 2,
        "curve_mode": "spline",
        "hierarchical": "stacked",
    },
    "web_optimized": {
        "detail_level": 4,
        "filter_speckle": 10,
        "color_precision": 4,
        "layer_difference": 32,
        "corner_threshold": 70,
        "length_threshold": 6.0,
        "splice_threshold": 55,
        "path_precision": 1,
        "curve_mode": "spline",
        "hierarchical": "stacked",
    },
    "artistic_vector": {
        "detail_level": 5,
        "filter_speckle": 8,
        "color_precision": 4,
        "layer_difference": 40,
        "corner_threshold": 75,
        "length_threshold": 5.5,
        "splice_threshold": 60,
        "path_precision": 2,
        "curve_mode": "spline",
        "hierarchical": "stacked",
    },
}


def resolve_effective_settings(
    requested: ConversionSettings, analysis: ImageAnalysisResult
) -> ConversionSettings:
    """Resolve mode preset parameters while strictly respecting the user's Accuracy/Detail slider."""
    effective = requested.model_copy(deep=True)
    if effective.mode == "smart_auto":
        # Preserve caller's detail_level and derive high-accuracy tracing parameters from it
        if effective.use_mode_preset:
            detail = max(1, min(10, int(requested.detail_level)))
            effective.filter_speckle = max(1, int(round(9 - detail * 0.8)))
            effective.color_precision = min(8, max(4, int(round(3 + detail * 0.5))))
            effective.layer_difference = max(2, int(round(32 - detail * 3.0)))
            effective.corner_threshold = int(round(70 - detail * 2.8))
            effective.length_threshold = round(max(1.8, 5.2 - detail * 0.34), 1)
            effective.splice_threshold = int(round(56 - detail * 2.0))
            effective.path_precision = 2 if detail <= 8 else 3
            effective.curve_mode = "spline"
            effective.hierarchical = "stacked"
        # Gently denoise only very noisy images when user hasn't configured denoise
        if analysis.noise_level > 0.55 and effective.denoise == 0 and requested.detail_level <= 8:
            effective.denoise = 1
    elif effective.use_mode_preset and effective.mode in MODE_PRESETS:
        preset = MODE_PRESETS[effective.mode]
        for key, value in preset.items():
            setattr(effective, key, value)
    return effective
