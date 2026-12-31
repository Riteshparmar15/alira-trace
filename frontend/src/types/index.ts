export type ThemeMode = 'light' | 'dark' | 'system';

export type ConversionMode =
  | 'smart_auto'
  | 'high_quality'
  | 'ultra_precision'
  | 'logo_precision'
  | 'web_optimized'
  | 'artistic_vector'
  | 'exact_pixel';

export type ColorMode =
  | 'original'
  | 'auto'
  | 'bw'
  | 'grayscale'
  | 'single'
  | '2'
  | '4'
  | '8'
  | '16'
  | '32'
  | '64'
  | '128'
  | '256';

export type PreviewMode = 'slider' | 'split' | 'vector' | 'original';
export type CanvasBackground = 'checkerboard' | 'white' | 'black' | 'custom';

export interface ConversionSettings {
  mode: ConversionMode;
  use_mode_preset: boolean;
  color_mode: ColorMode;
  hierarchical: 'stacked' | 'cutout';
  reconstruct_gradients: boolean;
  snap_geometry: boolean;
  detail_level: number;
  filter_speckle: number;
  color_precision: number;
  layer_difference: number;
  corner_threshold: number;
  length_threshold: number;
  splice_threshold: number;
  path_precision: number;
  curve_mode: 'spline' | 'polygon' | 'pixel';
  simplify: number;
  watershed_detail: number;
  max_colors: number | null;
  brightness: number;
  contrast: number;
  sharpness: number;
  denoise: number;
  remove_background: boolean;
  bg_tolerance: number;
  invert_colors: boolean;
  threshold: number;
  single_color: string;
  color_replacements: Record<string, string>;
  deleted_colors: string[];
  responsive: boolean;
  optimize_svg: boolean;
  minify_svg: boolean;
  pretty_print: boolean;
  remove_metadata: boolean;
  group_by_color: boolean;
  output_width: number | null;
  output_height: number | null;
  frame_index: number;
}

export interface DominantColor {
  hex: string;
  rgb: [number, number, number];
  percentage: number;
}

export interface ImageAnalysisResult {
  width: number;
  height: number;
  megapixels: number;
  format: string;
  has_alpha: boolean;
  frame_count: number;
  is_animated: boolean;
  byte_size: number;
  estimated_colors: number;
  edge_density: number;
  noise_level: number;
  complexity_score: number;
  is_grayscale: boolean;
  is_binary: boolean;
  has_solid_background: boolean;
  background_color: string | null;
  dominant_colors: DominantColor[];
  classification: string;
  recommended_mode: ConversionMode;
  recommended_reason: string;
}

export interface SVGValidationReport {
  valid: boolean;
  has_svg_namespace: boolean;
  has_viewbox: boolean;
  contains_embedded_raster: boolean;
  contains_external_refs: boolean;
  element_counts: Record<string, number>;
  path_count: number;
  node_count: number;
  gradient_count: number;
  unique_colors: number;
  width: string | null;
  height: string | null;
  viewbox: string | null;
  errors: string[];
  warnings: string[];
}

export interface QualityMetrics {
  method: string;
  visual_similarity: number | null;
  color_accuracy: number | null;
  edge_preservation: number | null;
  psnr_db: number | null;
  path_count: number;
  node_count: number;
  output_complexity: string;
  note: string;
}

export interface ConversionStats {
  original_size_bytes: number;
  svg_size_bytes: number;
  size_ratio: number;
  width: number;
  height: number;
  color_count: number;
  path_count: number;
  node_count: number;
  processing_time_ms: number;
  palette: string[];
}

export interface ConversionResponse {
  id: string;
  image_id: string;
  filename: string;
  status: string;
  mode: ConversionMode;
  engine_used: string;
  strategies_applied: string[];
  settings: ConversionSettings;
  analysis: ImageAnalysisResult;
  stats: ConversionStats;
  validation: SVGValidationReport;
  quality: QualityMetrics | null;
  svg: string;
  created_at: number;
  expires_at: number;
}

export interface HealthInfo {
  status: string;
  product: string;
  version: string;
  parent_brand: string;
  engines: {
    vtracer: { available: boolean; version: string | null };
    opencv: { available: boolean; version: string | null };
  };
  limits: {
    max_file_size_mb: number;
    max_megapixels: number;
    max_batch_files: number;
    retention_minutes: number;
  };
}
