/**
 * ALIRA TRACE Private Browser Engine (WebAssembly).
 *
 * Uses Rust-compiled `vtracer-wasm` directly inside the user's browser so the live
 * GitHub Pages deployment converts any PNG, JPG, WEBP, GIF, BMP, or ICO into genuine,
 * editable SVG cubic Bézier paths with zero server required and zero uploads leaving
 * the device.
 */

import { initVTracer, vectorize_rgba } from '../lib/vtracerBrowser';
import { tryBrowserHybridVectorize } from './browserHybridEngine';
import type { ConversionResponse, ConversionSettings } from '../types';

let wasmReadyPromise: Promise<void> | null = null;

function ensureWasmReady(): Promise<void> {
  if (!wasmReadyPromise) {
    const base = import.meta.env.BASE_URL || '/';
    wasmReadyPromise = initVTracer(`${base}wasm/vtracer_wasm_bg.wasm`).then(() => undefined);
  }
  return wasmReadyPromise;
}

function loadBitmap(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; cleanup: () => void }> {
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

function removeConnectedBackground(data: Uint8ClampedArray, w: number, h: number, tolerance: number): void {
  if (w < 2 || h < 2) return;
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const push = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    rs.push(data[i]);
    gs.push(data[i + 1]);
    bs.push(data[i + 2]);
  };
  for (let x = 0; x < w; x += Math.max(1, Math.floor(w / 64))) {
    push(x, 0);
    push(x, h - 1);
  }
  for (let y = 0; y < h; y += Math.max(1, Math.floor(h / 64))) {
    push(0, y);
    push(w - 1, y);
  }
  const med = (arr: number[]) => {
    const s = [...arr].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)] ?? 0;
  };
  const br = med(rs);
  const bg = med(gs);
  const bb = med(bs);
  const tolSq = tolerance * tolerance * 3;

  const isBg = (i: number) => {
    const dr = data[i] - br;
    const dg = data[i + 1] - bg;
    const db = data[i + 2] - bb;
    return dr * dr + dg * dg + db * db <= tolSq;
  };

  const visited = new Uint8Array(w * h);
  const stack: number[] = [];
  const trySeed = (x: number, y: number) => {
    const p = y * w + x;
    if (visited[p]) return;
    if (isBg(p * 4)) {
      visited[p] = 1;
      stack.push(p);
    }
  };
  for (let x = 0; x < w; x++) {
    trySeed(x, 0);
    trySeed(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    trySeed(0, y);
    trySeed(w - 1, y);
  }

  while (stack.length > 0) {
    const p = stack.pop()!;
    data[p * 4 + 3] = 0;
    const x = p % w;
    const y = (p - x) / w;
    if (x > 0) trySeed(x - 1, y);
    if (x < w - 1) trySeed(x + 1, y);
    if (y > 0) trySeed(x, y - 1);
    if (y < h - 1) trySeed(x, y + 1);
  }
}

function applyAdjustments(data: Uint8ClampedArray, w: number, h: number, s: ConversionSettings): boolean {
  let hasAlpha = false;
  const bright = (s.brightness / 100) * 128;
  const contrastFactor = Math.pow((s.contrast + 100) / 100, 1.5);
  const isGray = s.color_mode === 'grayscale';
  const isBw = s.color_mode === 'bw';
  const isSingle = s.color_mode === 'single';

  let sr = 24;
  let sg = 24;
  let sb = 27;
  if (isSingle) {
    const hx = normalizeHex(s.single_color).replace('#', '');
    if (hx.length === 6) {
      sr = parseInt(hx.slice(0, 2), 16) || 24;
      sg = parseInt(hx.slice(2, 4), 16) || 24;
      sb = parseInt(hx.slice(4, 6), 16) || 27;
    }
  }

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];
    const a = data[i + 3];
    if (a < 240) hasAlpha = true;

    if (s.brightness !== 0) {
      r += bright;
      g += bright;
      b += bright;
    }
    if (s.contrast !== 0) {
      r = (r - 128) * contrastFactor + 128;
      g = (g - 128) * contrastFactor + 128;
      b = (b - 128) * contrastFactor + 128;
    }
    if (s.invert_colors) {
      r = 255 - r;
      g = 255 - g;
      b = 255 - b;
    }

    r = Math.max(0, Math.min(255, r));
    g = Math.max(0, Math.min(255, g));
    b = Math.max(0, Math.min(255, b));

    if (isGray || isBw || isSingle) {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (isGray) {
        r = lum;
        g = lum;
        b = lum;
      } else if (isBw) {
        const v = lum < s.threshold ? 0 : 255;
        r = v;
        g = v;
        b = v;
      } else if (isSingle) {
        if (lum < s.threshold) {
          r = sr;
          g = sg;
          b = sb;
        } else {
          data[i + 3] = 0;
          hasAlpha = true;
        }
      }
    }

    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
  }

  if (s.remove_background) {
    removeConnectedBackground(data, w, h, s.bg_tolerance);
    hasAlpha = true;
  }

  return hasAlpha;
}

function applyPaletteEdits(svg: string, settings: ConversionSettings): string {
  const repl = settings.color_replacements;
  const del = new Set(settings.deleted_colors.map(normalizeHex));
  if (Object.keys(repl).length === 0 && del.size === 0) return svg;

  const normRepl: Record<string, string> = {};
  for (const [k, v] of Object.entries(repl)) {
    normRepl[normalizeHex(k)] = normalizeHex(v);
  }

  let out = svg.replace(/((?:fill|stop-color|stroke)=")(#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3}))"/g, (_m, prefix, hex) => {
    const n = normalizeHex(hex);
    if (del.has(n)) return `${prefix}none"`;
    return `${prefix}${normRepl[n] ?? hex}"`;
  });

  if (del.size > 0) {
    out = out.replace(/<path\b[^>]*\bfill="none"[^>]*\/>/g, '');
  }
  return out;
}

function postProcessSvg(rawSvg: string, w: number, h: number, s: ConversionSettings): string {
  let out = rawSvg.trim();
  if (s.remove_metadata) {
    out = out.replace(/<\?xml[^>]*\?>\s*/g, '').replace(/<!--[\s\S]*?-->\s*/g, '');
  }
  // Normalize root <svg> to carry viewBox and clean responsive dimensions
  out = out.replace(/<svg\b[^>]*>/i, (tag) => {
    let next = tag;
    if (!/viewBox=/i.test(next)) {
      next = next.replace(/>$/, ` viewBox="0 0 ${w} ${h}">`);
    }
    if (s.responsive) {
      next = next.replace(/\s+width="[^"]*"/gi, '').replace(/\s+height="[^"]*"/gi, '');
    } else {
      if (!/\bwidth=/i.test(next)) next = next.replace(/>$/, ` width="${w}">`);
      if (!/\bheight=/i.test(next)) next = next.replace(/>$/, ` height="${h}">`);
    }
    return next;
  });

  out = applyPaletteEdits(out, s);

  if (s.minify_svg) {
    out = out.replace(/>\s+</g, '><').replace(/\s{2,}/g, ' ').trim();
  }
  return out;
}

function inspectSvg(svg: string): { pathCount: number; nodeCount: number; gradientCount: number; palette: string[]; valid: boolean; hasRaster: boolean } {
  const pathMatches = svg.match(/<path\b[^>]*>/gi) ?? [];
  const polyMatches = svg.match(/<polygon\b[^>]*>/gi) ?? [];
  const gradMatches = svg.match(/<(?:linearGradient|radialGradient)\b/gi) ?? [];
  let nodeCount = 0;
  const cmdRe = /[MmLlHhVvCcSsQqTtAa]/g;
  for (const pm of pathMatches) {
    const dm = pm.match(/\bd="([^"]*)"/);
    if (dm) {
      const cmds = dm[1].match(cmdRe);
      if (cmds) nodeCount += cmds.length;
    }
  }
  const paletteSet = new Set<string>();
  const hexMatches = svg.match(/#(?:[0-9a-fA-F]{6})\b/g) ?? [];
  for (const hx of hexMatches) paletteSet.add(hx.toUpperCase());

  const hasRaster = /<image\b|data:image\/[a-zA-Z0-9.+-]+;base64,/i.test(svg);
  const valid = /<svg\b/i.test(svg) && (pathMatches.length + polyMatches.length) > 0 && !hasRaster;

  return {
    pathCount: pathMatches.length + polyMatches.length,
    nodeCount,
    gradientCount: gradMatches.length,
    palette: Array.from(paletteSet),
    valid,
    hasRaster,
  };
}

export async function vectorizeInBrowser(
  file: File,
  settings: ConversionSettings,
): Promise<ConversionResponse> {
  const t0 = performance.now();
  await ensureWasmReady();

  const bmp = await loadBitmap(file);
  const width = bmp.width;
  const height = bmp.height;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    bmp.cleanup();
    throw new Error('Canvas 2D context is unavailable in this browser.');
  }
  ctx.drawImage(bmp.source, 0, 0, width, height);
  bmp.cleanup();

  const imageData = ctx.getImageData(0, 0, width, height);
  const hasAlpha = applyAdjustments(imageData.data, width, height, settings);
  const rgbaBytes = new Uint8Array(imageData.data.buffer);

  const detail = Math.max(1, Math.min(10, Math.round(settings.detail_level)));
  const usePreset = settings.use_mode_preset;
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

  // Run full Hybrid Geometry + Gradient Engine first when in full-colour spline mode!
  let rawSvg: string | null = null;
  let engineUsed = 'browser_vtracer_wasm';
  let strategies: string[] = [];

  if (
    (settings.color_mode === 'original' || settings.color_mode === 'auto') &&
    settings.curve_mode === 'spline' &&
    (settings.reconstruct_gradients || settings.snap_geometry)
  ) {
    try {
      const hybrid = tryBrowserHybridVectorize(imageData.data, width, height, {
        reconstructGradients: settings.reconstruct_gradients,
        snapGeometry: settings.snap_geometry,
        detail,
        preserveSolidBg: !settings.remove_background,
      });
      if (hybrid) {
        rawSvg = hybrid.svg;
        engineUsed = 'browser_hybrid_gradient_bezier';
        strategies = ['On-Device Hybrid Engine', ...hybrid.strategies];
      }
    } catch {
      rawSvg = null;
    }
  }

  if (!rawSvg) {
    rawSvg = vectorize_rgba(rgbaBytes, width, height, {
      clustering: settings.color_mode === 'bw' ? 'bw' : 'color-cluster',
      mode: settings.curve_mode,
      hierarchical: settings.hierarchical,
      filterSpeckle: usePreset ? Math.max(1, Math.round(9 - detail * 0.8)) : settings.filter_speckle,
      colorPrecision: usePreset ? Math.min(8, Math.max(4, Math.round(3 + detail * 0.5))) : settings.color_precision,
      layerDifference: usePreset ? Math.max(2, Math.round(32 - detail * 3.0)) : settings.layer_difference,
      cornerThreshold: usePreset ? Math.round(70 - detail * 2.8) : settings.corner_threshold,
      lengthThreshold: usePreset ? Math.max(1.8, Number((5.2 - detail * 0.34).toFixed(1))) : settings.length_threshold,
      maxIterations: 12,
      spliceThreshold: usePreset ? Math.round(56 - detail * 2.0) : settings.splice_threshold,
      pathPrecision: usePreset ? (detail <= 8 ? 2 : 3) : settings.path_precision,
      maxColors,
      optimize: settings.optimize_svg ? 1 : 0,
      binaryThreshold: settings.threshold,
    });
    strategies = [
      'On-Device WebAssembly',
      'Cubic Bézier Fitting',
      settings.color_mode === 'bw' ? 'Binary Ink Thresholding' : 'High-Precision Colour Clustering',
    ];
  }

  const svg = postProcessSvg(rawSvg, width, height, settings);
  const info = inspectSvg(svg);
  const elapsedMs = Math.round(performance.now() - t0);
  const svgBytes = new TextEncoder().encode(svg).length;
  const now = Date.now() / 1000;

  if (settings.remove_background && !strategies.includes('Background Removed')) {
    strategies.push('Background Removed');
  }

  return {
    id: `local-${Math.random().toString(36).slice(2, 10)}`,
    image_id: `local-img-${Math.random().toString(36).slice(2, 10)}`,
    filename: file.name,
    status: 'completed',
    mode: settings.mode,
    engine_used: engineUsed,
    strategies_applied: strategies,
    settings,
    analysis: {
      width,
      height,
      megapixels: Number(((width * height) / 1_000_000).toFixed(3)),
      format: (file.type.split('/')[1] || 'image').toUpperCase(),
      has_alpha: hasAlpha,
      frame_count: 1,
      is_animated: false,
      byte_size: file.size,
      estimated_colors: info.palette.length,
      edge_density: 0,
      noise_level: 0,
      complexity_score: 0,
      is_grayscale: settings.color_mode === 'grayscale' || settings.color_mode === 'bw',
      is_binary: settings.color_mode === 'bw',
      has_solid_background: settings.remove_background,
      background_color: null,
      dominant_colors: info.palette.slice(0, 6).map((hex) => ({ hex, rgb: [0, 0, 0] as [number, number, number], percentage: 0 })),
      classification: 'Private Browser Mode',
      recommended_mode: 'smart_auto',
      recommended_reason: 'Processed locally on your device using Rust-compiled VTracer WebAssembly.',
    },
    stats: {
      original_size_bytes: file.size,
      svg_size_bytes: svgBytes,
      size_ratio: Number((svgBytes / Math.max(1, file.size)).toFixed(3)),
      width,
      height,
      color_count: info.palette.length,
      path_count: info.pathCount,
      node_count: info.nodeCount,
      processing_time_ms: elapsedMs,
      palette: info.palette,
    },
    validation: {
      valid: info.valid,
      has_svg_namespace: true,
      has_viewbox: true,
      contains_embedded_raster: info.hasRaster,
      contains_external_refs: false,
      element_counts: { path: info.pathCount },
      path_count: info.pathCount,
      node_count: info.nodeCount,
      gradient_count: info.gradientCount,
      unique_colors: info.palette.length,
      width: settings.responsive ? null : String(width),
      height: settings.responsive ? null : String(height),
      viewbox: `0 0 ${width} ${height}`,
      errors: info.valid ? [] : ['Browser vectorization produced no paths.'],
      warnings: [],
    },
    quality: null,
    svg,
    created_at: now,
    expires_at: now + 1800,
  };
}
