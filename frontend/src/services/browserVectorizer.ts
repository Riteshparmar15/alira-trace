/**
 * ALIRA TRACE — 4-Stage Browser Vectorization Pipeline.
 *
 *   Stage 1: Smart Preprocessing (2x–3x upscale <1024px, bilateral filter, AA fringe cleanup)
 *   Stage 2: High-Precision Contour Extraction & Curve Fitting
 *            (Official @visioncortex/vtracer v1.1.0 WASM spline mode + exact <circle> & <3° line fit)
 *   Stage 3: PCA / 2D Regression Gradient Reconstruction (5–7 stop linear/radial/conic gradients)
 *   Stage 4: SVG Cleanup & Semantic Layer Optimization
 *
 * Supports two user-selectable modes:
 *   - "logo_precision"  (Logo / Geometric Precision — default)
 *   - "high_quality"    (Full Color Illustration)
 */

import { initVTracer, vectorize_rgba } from '../lib/vtracerBrowser';
import { tryBrowserHybridVectorize } from './browserHybridEngine';
import { runStage1Preprocessing } from './preprocessing';
import { cleanupAndOptimizeSvg } from '../utils/svgOptimizer';
import type { ConversionResponse, ConversionSettings } from '../types';

let wasmReadyPromise: Promise<void> | null = null;

function ensureWasmReady(): Promise<void> {
  if (!wasmReadyPromise) {
    const base = import.meta.env.BASE_URL || '/';
    wasmReadyPromise = initVTracer(`${base}wasm/vtracer_wasm_bg.wasm`).then(() => undefined);
  }
  return wasmReadyPromise;
}

function loadBitmap(
  file: File,
): Promise<{ source: CanvasImageSource; width: number; height: number; cleanup: () => void }> {
  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(file, { imageOrientation: 'from-image' }).then((bmp) => ({
      source: bmp,
      width: bmp.width,
      height: bmp.height,
      cleanup: () => bmp.close(),
    }));
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () =>
      resolve({
        source: img,
        width: img.naturalWidth,
        height: img.naturalHeight,
        cleanup: () => URL.revokeObjectURL(url),
      });
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function normalizeHex(color: string): string {
  const c = color.trim().toUpperCase();
  if (!c.startsWith('#')) return c;
  if (c.length === 4) return `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}`;
  return c;
}

function applyPaletteEdits(svg: string, settings: ConversionSettings): string {
  const repl = settings.color_replacements;
  const del = new Set(settings.deleted_colors.map(normalizeHex));
  if (Object.keys(repl).length === 0 && del.size === 0) return svg;

  const normRepl: Record<string, string> = {};
  for (const [k, v] of Object.entries(repl)) {
    normRepl[normalizeHex(k)] = normalizeHex(v);
  }

  let out = svg.replace(
    /((?:fill|stop-color|stroke)=")(#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3}))"/g,
    (_m, prefix, hex) => {
      const n = normalizeHex(hex);
      if (del.has(n)) return `${prefix}none"`;
      return `${prefix}${normRepl[n] ?? hex}"`;
    },
  );

  if (del.size > 0) {
    out = out.replace(/<path\b(?![^>]*clip-path)[^>]*\bfill="none"[^>]*\/>/g, '');
  }
  return out;
}

export async function vectorizeInBrowser(
  file: File,
  settings: ConversionSettings,
): Promise<ConversionResponse> {
  const t0 = performance.now();
  await ensureWasmReady();

  const bmp = await loadBitmap(file);
  const origW = bmp.width;
  const origH = bmp.height;

  const isIllustrationMode = settings.mode === 'high_quality' || settings.mode === 'artistic_vector';
  const isLogoMode = !isIllustrationMode;

  // STAGE 1 — Smart Preprocessing (upscale <1024px in Logo mode, bilateral denoise, AA fringe cleanup)
  const proc = runStage1Preprocessing(bmp.source, origW, origH, {
    enableUpscale: isLogoMode && origW * origH <= 1_050_000,
    enableBilateral: isLogoMode && (settings.denoise > 0 || settings.reconstruct_gradients),
    enableFringeCleanup: isLogoMode,
    removeBackground: settings.remove_background,
    bgTolerance: settings.bg_tolerance,
    brightness: settings.brightness,
    contrast: settings.contrast,
    invertColors: settings.invert_colors,
    colorMode: settings.color_mode,
    threshold: settings.threshold,
    singleColor: settings.single_color,
    denoiseStrength: Math.max(2, settings.denoise),
  });
  bmp.cleanup();

  const { data, width, height, hasAlpha } = proc;
  const rgbaBytes = new Uint8Array(data.buffer);
  const detail = Math.max(1, Math.min(10, Math.round(settings.detail_level)));
  const usePreset = settings.use_mode_preset;

  // Area-aware speckle threshold: remove tiny noise islands below 0.05% of image area
  const autoFilterSpeckle = Math.max(2, Math.round(Math.sqrt(width * height * 0.0005)));

  const maxColors =
    settings.color_mode === '2' ||
    settings.color_mode === '4' ||
    settings.color_mode === '8' ||
    settings.color_mode === '16' ||
    settings.color_mode === '32' ||
    settings.color_mode === '64' ||
    settings.color_mode === '128' ||
    settings.color_mode === '256'
      ? Number(settings.color_mode)
      : undefined;

  // STAGES 2 & 3 — Contour Extraction, Primitive Snapping & PCA Gradient Reconstruction
  let rawSvg: string | null = null;
  let engineUsed = 'browser_vtracer_wasm';
  let strategies: string[] = [...proc.appliedSteps];

  if (
    isLogoMode &&
    (settings.color_mode === 'original' || settings.color_mode === 'auto') &&
    settings.curve_mode === 'spline' &&
    (settings.reconstruct_gradients || settings.snap_geometry)
  ) {
    try {
      const hybrid = tryBrowserHybridVectorize(data, width, height, {
        reconstructGradients: settings.reconstruct_gradients,
        snapGeometry: settings.snap_geometry,
        detail,
        preserveSolidBg: !settings.remove_background,
      });
      if (hybrid) {
        rawSvg = hybrid.svg;
        engineUsed = 'browser_hybrid_gradient_bezier';
        strategies = ['Logo / Geometric Precision', ...proc.appliedSteps, ...hybrid.strategies];
      }
    } catch {
      rawSvg = null;
    }
  }

  if (!rawSvg) {
    rawSvg = vectorize_rgba(rgbaBytes, width, height, {
      clustering: settings.color_mode === 'bw' ? 'bw' : 'color-cluster',
      mode: settings.curve_mode, // default "spline" (cubic Bézier curves, never raw polygons)
      hierarchical: settings.hierarchical,
      filterSpeckle: usePreset ? Math.min(autoFilterSpeckle, Math.max(2, Math.round(10 - detail * 0.7))) : settings.filter_speckle,
      colorPrecision: usePreset ? Math.min(8, Math.max(5, Math.round(4 + detail * 0.4))) : settings.color_precision,
      layerDifference: usePreset ? Math.max(2, Math.round(30 - detail * 2.7)) : settings.layer_difference,
      cornerThreshold: usePreset ? 60 : settings.corner_threshold, // 55°–65° keeps sharp/beveled corners crisp
      lengthThreshold: usePreset ? Math.max(2.2, Number((4.8 - detail * 0.24).toFixed(1))) : settings.length_threshold,
      maxIterations: 12,
      spliceThreshold: usePreset ? 45 : settings.splice_threshold,
      pathPrecision: usePreset ? 2 : settings.path_precision,
      maxColors,
      optimize: settings.optimize_svg ? 1 : 0,
      binaryThreshold: settings.threshold,
    });
    strategies = [
      isIllustrationMode ? 'Full Color Illustration' : 'Cubic Bézier Splines',
      ...proc.appliedSteps,
      settings.color_mode === 'bw' ? 'Binary Ink Thresholding' : 'VTracer 1.1.0 Spline Engine',
    ];
  }

  // Apply interactive colour edits before final cleanup
  rawSvg = applyPaletteEdits(rawSvg, settings);

  // STAGE 4 — SVG Cleanup, Coordinate Rounding (2dp), Semantic Layers & Stats
  const cleaned = cleanupAndOptimizeSvg(rawSvg, width, height, {
    precision: settings.path_precision,
    responsive: settings.responsive,
    removeMetadata: settings.remove_metadata,
    minify: settings.minify_svg,
    prettyPrint: settings.pretty_print,
    semanticLayers: true,
  });

  const elapsedMs = Math.round(performance.now() - t0);
  const now = Date.now() / 1000;

  return {
    id: `local-${Math.random().toString(36).slice(2, 10)}`,
    image_id: `local-img-${Math.random().toString(36).slice(2, 10)}`,
    filename: file.name,
    status: 'completed',
    mode: settings.mode,
    engine_used: engineUsed,
    strategies_applied: Array.from(new Set(strategies)),
    settings,
    analysis: {
      width: origW,
      height: origH,
      megapixels: Number(((origW * origH) / 1_000_000).toFixed(3)),
      format: (file.type.split('/')[1] || 'image').toUpperCase(),
      has_alpha: hasAlpha,
      frame_count: 1,
      is_animated: false,
      byte_size: file.size,
      estimated_colors: cleaned.palette.length,
      edge_density: 0,
      noise_level: 0,
      complexity_score: 0,
      is_grayscale: settings.color_mode === 'grayscale' || settings.color_mode === 'bw',
      is_binary: settings.color_mode === 'bw',
      has_solid_background: proc.detectedBgRgb !== null,
      background_color: proc.detectedBgRgb
        ? `#${proc.detectedBgRgb.map((c) => c.toString(16).padStart(2, '0').toUpperCase()).join('')}`
        : null,
      dominant_colors: cleaned.palette.slice(0, 6).map((hex) => ({
        hex,
        rgb: [0, 0, 0] as [number, number, number],
        percentage: 0,
      })),
      classification: isIllustrationMode ? 'Full Color Illustration' : 'Logo / Geometric Precision',
      recommended_mode: 'logo_precision',
      recommended_reason: 'Processed on-device through the 4-stage ALIRA TRACE pipeline.',
    },
    stats: {
      original_size_bytes: file.size,
      svg_size_bytes: cleaned.bytes,
      size_ratio: Number((cleaned.bytes / Math.max(1, file.size)).toFixed(3)),
      width: origW,
      height: origH,
      color_count: cleaned.palette.length,
      path_count: cleaned.pathCount,
      node_count: cleaned.nodeCount,
      processing_time_ms: elapsedMs,
      palette: cleaned.palette,
    },
    validation: {
      valid: cleaned.valid,
      has_svg_namespace: true,
      has_viewbox: true,
      contains_embedded_raster: cleaned.hasRaster,
      contains_external_refs: false,
      element_counts: { path: cleaned.pathCount },
      path_count: cleaned.pathCount,
      node_count: cleaned.nodeCount,
      gradient_count: cleaned.gradientCount,
      unique_colors: cleaned.palette.length,
      width: settings.responsive ? null : String(origW),
      height: settings.responsive ? null : String(origH),
      viewbox: `0 0 ${width} ${height}`,
      errors: cleaned.valid ? [] : ['Vectorization produced no vector primitives.'],
      warnings: [],
    },
    quality: null,
    svg: cleaned.svg,
    created_at: now,
    expires_at: now + 1800,
  };
}
