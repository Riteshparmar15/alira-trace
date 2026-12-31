/**
 * ALIRA TRACE — Commercial Hybrid Vectorization Pipeline (Browser WASM + SVGO).
 *
 * 5 tuned production presets powered by official `@visioncortex/vtracer` v1.1.0 WASM
 * (`clustering: 'watershed'` + `hierarchical: 'cutout'` + `mode: 'spline'` + `simplify`
 * + `optimize: 2` + `adaptive: true` for Line Art), plus our pure-TS Sub-Pixel Geometry
 * & PCA Gradient Reconstruction Engine for Smooth Gradient metallic/shaded logos,
 * finalized with official `svgo/browser` multipass optimization.
 *
 * Mode mapping (kept 100% compatible with existing backend ConversionMode enum):
 *   - `logo_precision`  -> Smooth Gradient (Hybrid PCA gradients + circles + straight edges)
 *   - `web_optimized`   -> Logo (watershed cutout, detail 96, maxColors 12, optimize 2)
 *   - `high_quality`    -> Illustration (watershed cutout, detail 160, maxColors 48, optimize 2)
 *   - `ultra_precision` -> Photo (watershed cutout, detail 210, full color, optimize 2)
 *   - `artistic_vector` -> Line Art (bw clustering, adaptive Bradley–Roth threshold, optimize 2)
 */

import { initVTracer, vectorize_rgba } from '../lib/vtracerBrowser';
import { tryBrowserHybridVectorize } from './browserHybridEngine';
import { vectorizeExactPixelRects } from './exactPixelEngine';
import { computeUpscaleFactor, runStage1Preprocessing, upscaleCanvas } from './preprocessing';
import { runClosedLoopRefinement } from './residualRefiner';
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

function resolveModeLabel(mode: ConversionSettings['mode']): string {
  switch (mode) {
    case 'logo_precision':
    case 'smart_auto':
      return 'Smooth Gradient';
    case 'web_optimized':
      return 'Logo';
    case 'high_quality':
      return 'Illustration';
    case 'ultra_precision':
      return 'Photo';
    case 'artistic_vector':
      return 'Line Art';
    case 'exact_pixel':
      return 'Exact 100%';
    default:
      return 'Smooth Gradient';
  }
}

export async function vectorizeInBrowser(
  file: File,
  settings: ConversionSettings,
): Promise<ConversionResponse> {
  const t0 = performance.now();
  const mode = settings.mode;
  const isExactPixel = mode === 'exact_pixel';

  if (!isExactPixel) {
    await ensureWasmReady();
  }

  const bmp = await loadBitmap(file);
  const origW = bmp.width;
  const origH = bmp.height;

  // MODE 6 — Honest Lossless "Exact 100%" Pixel-Vector (2D Greedy Merged `<rect>` RLE)
  if (isExactPixel) {
    const native = upscaleCanvas(bmp.source, origW, origH, 1);
    bmp.cleanup();
    const rle = vectorizeExactPixelRects(native.imageData.data, native.width, native.height);
    const edited = applyPaletteEdits(rle.svg, settings);
    const cleaned = cleanupAndOptimizeSvg(edited, native.width, native.height, {
      precision: 0,
      responsive: settings.responsive,
      removeMetadata: true,
      skipSvgo: true, // Keep lossless output snappy and untouched
    });
    const elapsedMs = Math.round(performance.now() - t0);
    const now = Date.now() / 1000;
    const warnings = rle.truncated
      ? [`Image complexity reached ${rle.rectCount.toLocaleString()} <rect> limit; use Smooth Gradient or Photo for compact SVGs.`]
      : [];
    return {
      id: `local-${Math.random().toString(36).slice(2, 10)}`,
      image_id: `local-img-${Math.random().toString(36).slice(2, 10)}`,
      filename: file.name,
      status: 'completed',
      mode: settings.mode,
      engine_used: 'exact-rle-rect-1.0',
      strategies_applied: ['Lossless 2D RLE Rects', 'Zero Raster Embeds', 'Crisp Edges'],
      settings,
      analysis: {
        width: origW,
        height: origH,
        megapixels: Number(((origW * origH) / 1_000_000).toFixed(3)),
        format: (file.type.split('/')[1] || 'image').toUpperCase(),
        has_alpha: true,
        frame_count: 1,
        is_animated: false,
        byte_size: file.size,
        estimated_colors: rle.colorCount,
        edge_density: 0,
        noise_level: 0,
        complexity_score: 0,
        is_grayscale: false,
        is_binary: false,
        has_solid_background: false,
        background_color: null,
        dominant_colors: cleaned.palette.slice(0, 6).map((hex) => ({
          hex,
          rgb: [0, 0, 0] as [number, number, number],
          percentage: 0,
        })),
        classification: 'Exact 100%',
        recommended_mode: 'exact_pixel',
        recommended_reason: 'Lossless 2D greedy run-length SVG rectangle reconstruction.',
      },
      stats: {
        original_size_bytes: file.size,
        svg_size_bytes: cleaned.bytes,
        size_ratio: Number((cleaned.bytes / Math.max(1, file.size)).toFixed(3)),
        width: origW,
        height: origH,
        color_count: rle.colorCount,
        path_count: rle.rectCount,
        node_count: rle.rectCount * 4,
        processing_time_ms: elapsedMs,
        palette: cleaned.palette,
      },
      validation: {
        valid: cleaned.valid,
        has_svg_namespace: true,
        has_viewbox: true,
        contains_embedded_raster: cleaned.hasRaster,
        contains_external_refs: false,
        element_counts: { rect: rle.rectCount },
        path_count: rle.rectCount,
        node_count: rle.rectCount * 4,
        gradient_count: 0,
        unique_colors: rle.colorCount,
        width: settings.responsive ? null : String(origW),
        height: settings.responsive ? null : String(origH),
        viewbox: `0 0 ${origW} ${origH}`,
        errors: cleaned.valid ? [] : ['Lossless conversion produced no vector primitives.'],
        warnings,
      },
      quality: null,
      svg: cleaned.svg,
      created_at: now,
      expires_at: now + 1800,
    };
  }

  const isSmoothGradient = mode === 'logo_precision' || mode === 'smart_auto';
  const isLogoClean = mode === 'web_optimized';
  const isIllustration = mode === 'high_quality';
  const isPhoto = mode === 'ultra_precision';
  const isLineArt = mode === 'artistic_vector' || settings.color_mode === 'bw';

  // Capture untouched resized RGBA BEFORE bilateral/fringe filtering for exact v2.0 sampling
  const enableUpscale = (isSmoothGradient || isLogoClean) && origW * origH <= 1_050_000;
  let origResizedRgba: Uint8ClampedArray | undefined;
  if (isSmoothGradient) {
    const sf = computeUpscaleFactor(origW, origH, enableUpscale);
    origResizedRgba = upscaleCanvas(bmp.source, origW, origH, sf).imageData.data;
  }

  // STAGE 1 — Smart Preprocessing (upscale <1024px, edge-preserving bilateral denoise, fringe cleanup)
  const proc = runStage1Preprocessing(bmp.source, origW, origH, {
    enableUpscale,
    enableBilateral: (isSmoothGradient || isLogoClean || isIllustration) && (settings.denoise > 0 || isSmoothGradient),
    enableFringeCleanup: isSmoothGradient || isLogoClean,
    removeBackground: settings.remove_background,
    bgTolerance: settings.bg_tolerance,
    brightness: settings.brightness,
    contrast: settings.contrast,
    invertColors: settings.invert_colors,
    colorMode: isLineArt ? 'original' : settings.color_mode,
    threshold: settings.threshold,
    singleColor: settings.single_color,
    denoiseStrength: Math.max(isSmoothGradient ? 3 : 2, settings.denoise),
  });
  bmp.cleanup();

  const { data, width, height, hasAlpha } = proc;
  const rgbaBytes = new Uint8Array(data.buffer);
  const detail = Math.max(1, Math.min(10, Math.round(settings.detail_level)));
  const simplifyVal = Number(Math.max(0.5, Math.min(2.5, settings.simplify ?? 1.2)).toFixed(2));
  const wdVal = Math.max(64, Math.min(220, Math.round(settings.watershed_detail ?? 145)));

  const colorModeCap =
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

  // STAGE 2A/3 — hybrid-pca-vtracer-2.0 (2D Multi-Layer Gradients + 15° Ring Arcs + Residual Refinement)
  let rawSvg: string | null = null;
  let engineUsed = '@visioncortex/vtracer-1.1';
  let strategies: string[] = [];

  if (
    isSmoothGradient &&
    !isLineArt &&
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
        origRgba: origResizedRgba,
      });
      if (hybrid) {
        rawSvg = hybrid.svg;
        engineUsed = 'hybrid-pca-vtracer-2.0';
        strategies = ['Smooth Gradient', ...hybrid.strategies];

        // Closed-Loop Residual Refinement (up to 3 passes, stops early >= 99.7%/99.7%)
        if (settings.reconstruct_gradients && hybrid.shapes.length > 0 && origResizedRgba) {
          const ref = await runClosedLoopRefinement(
            rawSvg,
            origResizedRgba,
            width,
            height,
            hybrid.shapes,
            3,
            2200,
          );
          if (ref.passesApplied > 0) {
            rawSvg = ref.svg;
            strategies.push(`Residual Refine (${ref.passesApplied}p)`);
          }
        }
      }
    } catch {
      rawSvg = null;
    }
  }

  // STAGE 2B — Official @visioncortex/vtracer v1.1 Watershed / Stacked / Adaptive Presets
  // Note: `hierarchical: 'stacked'` prevents sub-pixel anti-aliasing seam cracks between
  // abutting shapes when rendered in browsers, Figma, and Illustrator.
  if (!rawSvg) {
    if (isLineArt) {
      rawSvg = vectorize_rgba(rgbaBytes, width, height, {
        clustering: 'bw',
        adaptive: true,
        mode: 'spline',
        filterSpeckle: settings.use_mode_preset ? 8 : settings.filter_speckle,
        simplify: simplifyVal,
        pathPrecision: settings.path_precision,
        binaryThreshold: settings.threshold,
        optimize: 2,
      });
      // VTracer BW outputs only black ink strokes (omitting white paper background).
      // Preserve opaque white paper backdrop unless Remove Background is enabled.
      if (!settings.remove_background) {
        rawSvg = rawSvg.replace(
          /(<svg\b[^>]*>)/i,
          `$1<rect width="${width}" height="${height}" fill="#FFFFFF"/>`,
        );
      }
      strategies = ['Line Art (Adaptive BW)', ...proc.appliedSteps, 'SVGO Multipass'];
    } else if (isLogoClean) {
      rawSvg = vectorize_rgba(rgbaBytes, width, height, {
        clustering: 'watershed',
        watershedDetail: wdVal,
        hierarchical: 'stacked',
        mode: 'spline',
        filterSpeckle: settings.use_mode_preset ? 12 : settings.filter_speckle,
        cornerThreshold: 55,
        lengthThreshold: 4.0,
        spliceThreshold: 45,
        simplify: simplifyVal,
        maxColors: colorModeCap ?? settings.max_colors ?? undefined,
        pathPrecision: settings.path_precision,
        optimize: 2,
      });
      strategies = ['Logo (Watershed)', ...proc.appliedSteps, 'SVGO Multipass'];
    } else if (isIllustration) {
      rawSvg = vectorize_rgba(rgbaBytes, width, height, {
        clustering: 'watershed',
        watershedDetail: wdVal,
        hierarchical: 'stacked',
        mode: 'spline',
        filterSpeckle: settings.use_mode_preset ? 8 : settings.filter_speckle,
        cornerThreshold: 60,
        simplify: simplifyVal,
        maxColors: colorModeCap ?? settings.max_colors ?? undefined,
        pathPrecision: settings.path_precision,
        optimize: 2,
      });
      strategies = ['Illustration (Watershed)', ...proc.appliedSteps, 'SVGO Multipass'];
    } else if (isPhoto) {
      rawSvg = vectorize_rgba(rgbaBytes, width, height, {
        clustering: 'watershed',
        watershedDetail: wdVal,
        hierarchical: 'stacked',
        mode: 'spline',
        filterSpeckle: settings.use_mode_preset ? 6 : settings.filter_speckle,
        simplify: simplifyVal,
        maxColors: colorModeCap ?? settings.max_colors ?? undefined,
        pathPrecision: settings.path_precision,
        optimize: 2,
      });
      strategies = ['Photo (Watershed High)', ...proc.appliedSteps, 'SVGO Multipass'];
    } else {
      // Smooth Gradient fallback when image is full-bleed complex scene
      rawSvg = vectorize_rgba(rgbaBytes, width, height, {
        clustering: 'watershed',
        watershedDetail: wdVal,
        hierarchical: 'stacked',
        mode: 'spline',
        filterSpeckle: 10,
        cornerThreshold: 60,
        lengthThreshold: 4.0,
        spliceThreshold: 45,
        simplify: simplifyVal,
        maxColors: colorModeCap ?? settings.max_colors ?? undefined,
        pathPrecision: settings.path_precision,
        optimize: 2,
      });
      strategies = ['Watershed Smooth', ...proc.appliedSteps, 'SVGO Multipass'];
    }
  }

  rawSvg = applyPaletteEdits(rawSvg, settings);

  // STAGE 4 — Official SVGO Multipass Optimization & Validation
  const cleaned = cleanupAndOptimizeSvg(rawSvg, width, height, {
    precision: settings.path_precision,
    responsive: settings.responsive,
    removeMetadata: settings.remove_metadata,
    minify: settings.minify_svg,
    prettyPrint: settings.pretty_print,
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
      is_grayscale: isLineArt || settings.color_mode === 'grayscale',
      is_binary: isLineArt,
      has_solid_background: proc.detectedBgRgb !== null,
      background_color: proc.detectedBgRgb
        ? `#${proc.detectedBgRgb.map((c) => c.toString(16).padStart(2, '0').toUpperCase()).join('')}`
        : null,
      dominant_colors: cleaned.palette.slice(0, 6).map((hex) => ({
        hex,
        rgb: [0, 0, 0] as [number, number, number],
        percentage: 0,
      })),
      classification: resolveModeLabel(mode),
      recommended_mode: 'logo_precision',
      recommended_reason: 'Processed on-device via ALIRA TRACE hybrid pipeline + SVGO.',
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
