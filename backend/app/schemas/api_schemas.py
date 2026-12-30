"""Pydantic API schemas for ALIRA TRACE."""

from __future__ import annotations

from typing import Dict, List, Literal, Optional

from pydantic import BaseModel, Field

ConversionMode = Literal[
    "smart_auto",
    "high_quality",
    "ultra_precision",
    "logo_precision",
    "web_optimized",
    "artistic_vector",
]

ColorMode = Literal[
    "original",
    "auto",
    "bw",
    "grayscale",
    "single",
    "2",
    "4",
    "8",
    "16",
    "32",
    "64",
    "128",
    "256",
]

HierarchicalMode = Literal["stacked", "cutout"]


class ConversionSettings(BaseModel):
    mode: ConversionMode = "smart_auto"
    use_mode_preset: bool = True
    color_mode: ColorMode = "original"
    hierarchical: HierarchicalMode = "stacked"

    # All-in-one precision controls
    reconstruct_gradients: bool = True
    snap_geometry: bool = True

    # Vector tracing tuning
    detail_level: int = Field(default=8, ge=1, le=10)
    filter_speckle: int = Field(default=4, ge=0, le=64)
    color_precision: int = Field(default=6, ge=1, le=8)
    layer_difference: int = Field(default=16, ge=1, le=128)
    corner_threshold: int = Field(default=60, ge=0, le=180)
    length_threshold: float = Field(default=4.0, ge=1.0, le=16.0)
    splice_threshold: int = Field(default=45, ge=0, le=180)
    path_precision: int = Field(default=2, ge=0, le=6)
    curve_mode: Literal["spline", "polygon", "pixel"] = "spline"

    # Image preprocessing adjustments
    brightness: float = Field(default=0.0, ge=-100.0, le=100.0)
    contrast: float = Field(default=0.0, ge=-100.0, le=100.0)
    sharpness: float = Field(default=0.0, ge=-100.0, le=100.0)
    denoise: int = Field(default=0, ge=0, le=10)
    remove_background: bool = False
    bg_tolerance: int = Field(default=28, ge=1, le=100)
    invert_colors: bool = False
    threshold: int = Field(default=128, ge=1, le=254)
    single_color: str = Field(default="#18181B")

    # Color palette overrides (mapping original hex -> replacement hex, or hex to delete)
    color_replacements: Dict[str, str] = Field(default_factory=dict)
    deleted_colors: List[str] = Field(default_factory=list)

    # SVG output settings
    responsive: bool = True
    optimize_svg: bool = True
    minify_svg: bool = False
    pretty_print: bool = False
    remove_metadata: bool = True
    group_by_color: bool = False
    output_width: Optional[int] = Field(default=None, ge=1, le=16384)
    output_height: Optional[int] = Field(default=None, ge=1, le=16384)
    frame_index: int = Field(default=0, ge=0)


class ImageAnalysisResult(BaseModel):
    width: int
    height: int
    megapixels: float
    format: str
    has_alpha: bool
    frame_count: int = 1
    is_animated: bool = False
    byte_size: int
    estimated_colors: int
    edge_density: float
    noise_level: float
    complexity_score: float
    is_grayscale: bool
    is_binary: bool
    has_solid_background: bool
    background_color: Optional[str] = None
    dominant_colors: List[Dict[str, object]]
    classification: str
    recommended_mode: ConversionMode
    recommended_reason: str


class SVGValidationReport(BaseModel):
    valid: bool
    has_svg_namespace: bool
    has_viewbox: bool
    contains_embedded_raster: bool
    contains_external_refs: bool
    element_counts: Dict[str, int]
    path_count: int
    node_count: int
    gradient_count: int = 0
    unique_colors: int
    width: Optional[str] = None
    height: Optional[str] = None
    viewbox: Optional[str] = None
    errors: List[str] = Field(default_factory=list)
    warnings: List[str] = Field(default_factory=list)


class QualityMetrics(BaseModel):
    method: str
    visual_similarity: Optional[float] = None
    color_accuracy: Optional[float] = None
    edge_preservation: Optional[float] = None
    psnr_db: Optional[float] = None
    path_count: int
    node_count: int
    output_complexity: str
    note: str


class ConversionStats(BaseModel):
    original_size_bytes: int
    svg_size_bytes: int
    size_ratio: float
    width: int
    height: int
    color_count: int
    path_count: int
    node_count: int
    processing_time_ms: int
    palette: List[str]


class ConversionResponse(BaseModel):
    id: str
    image_id: str
    filename: str
    status: str
    mode: ConversionMode
    engine_used: str = "hybrid_precision"
    strategies_applied: List[str] = Field(default_factory=list)
    settings: ConversionSettings
    analysis: ImageAnalysisResult
    stats: ConversionStats
    validation: SVGValidationReport
    quality: Optional[QualityMetrics] = None
    svg: str
    created_at: float
    expires_at: float


class OptimizeSVGRequest(BaseModel):
    svg: str
    precision: int = Field(default=2, ge=0, le=6)
    remove_metadata: bool = True
    minify: bool = False
    pretty_print: bool = False
    responsive: bool = True
    group_by_color: bool = False


class ValidateSVGRequest(BaseModel):
    svg: str


class ExportCodeRequest(BaseModel):
    svg: str
    format: Literal["html", "react_jsx", "react_tsx", "vue", "angular", "css_bg", "data_uri", "sprite"]
    component_name: str = Field(default="AliraVectorIcon", min_length=1, max_length=64)
    use_current_color: bool = False
    responsive: bool = True
    accessible_title: Optional[str] = None
