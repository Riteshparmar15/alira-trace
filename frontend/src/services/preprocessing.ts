/**
 * Stage 1 — Smart Image Preprocessing for ALIRA TRACE.
 *
 * Pure TypeScript + HTML5 Canvas (runs in browser with zero server dependency):
 *  1. Auto-upscale low-res inputs (< 1024px max dimension) by 2x–3x using high-quality
 *     bicubic/smooth canvas resampling so curved corners have sub-pixel tracing precision.
 *  2. Edge-preserving bilateral filter (removes JPEG compression noise and brushed
 *     metal micro-grain without blurring crisp logo edges).
 *  3. Anti-alias fringe cleanup: detects dominant border background color and snaps
 *     semi-blended boundary pixels cleanly into either foreground or background so
 *     thin dark/gray halo paths are never emitted by the tracer.
 */

export interface PreprocessOptions {
  enableUpscale: boolean;
  enableBilateral: boolean;
  enableFringeCleanup: boolean;
  removeBackground: boolean;
  bgTolerance: number;
  brightness: number;
  contrast: number;
  invertColors: boolean;
  colorMode: string;
  threshold: number;
  singleColor: string;
  denoiseStrength: number; // 0..10
}

export interface PreprocessedResult {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  origWidth: number;
  origHeight: number;
  scaleFactor: number;
  hasAlpha: boolean;
  detectedBgRgb: [number, number, number] | null;
  appliedSteps: string[];
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function medianOf(arr: number[]): number {
  if (arr.length === 0) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/**
 * Determine auto-upscale factor for low-resolution images (< 1024px).
 * Caps upscaled max dimension at ~2048px so tracing remains fast in browser memory.
 */
export function computeUpscaleFactor(w: number, h: number, enable: boolean): number {
  if (!enable) return 1;
  const maxDim = Math.max(w, h);
  if (maxDim >= 1024) return 1;
  if (maxDim <= 420) return 3;
  return 2;
}

/**
 * High-quality upscaling using progressive Canvas smoothing (`imageSmoothingQuality = 'high'`).
 */
export function upscaleCanvas(
  source: CanvasImageSource,
  origW: number,
  origH: number,
  scaleFactor: number,
): { width: number; height: number; imageData: ImageData } {
  const targetW = Math.max(1, Math.round(origW * scaleFactor));
  const targetH = Math.max(1, Math.round(origH * scaleFactor));
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D context is unavailable.');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, targetW, targetH);
  return {
    width: targetW,
    height: targetH,
    imageData: ctx.getImageData(0, 0, targetW, targetH),
  };
}

/**
 * Fast edge-preserving bilateral filter (5x5 window) on RGBA pixels.
 * Removes JPEG ringing and brushed-metal grain while preserving razor-sharp edges.
 */
export function applyBilateralFilter(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  sigmaColor = 24,
  sigmaSpace = 2.0,
): void {
  const copy = new Uint8ClampedArray(data);
  const inv2SC2 = 1 / (2 * sigmaColor * sigmaColor);
  const inv2SS2 = 1 / (2 * sigmaSpace * sigmaSpace);
  const r = 2;

  // Precompute spatial Gaussian weights for 5x5 kernel
  const spatial = new Float32Array((2 * r + 1) * (2 * r + 1));
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      spatial[(dy + r) * 5 + (dx + r)] = Math.exp(-(dx * dx + dy * dy) * inv2SS2);
    }
  }

  for (let y = r; y < h - r; y++) {
    for (let x = r; x < w - r; x++) {
      const ci = (y * w + x) * 4;
      const ca = copy[ci + 3];
      if (ca < 16) continue; // skip fully transparent pixels

      const cr = copy[ci];
      const cg = copy[ci + 1];
      const cb = copy[ci + 2];

      let sumW = 0;
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;

      for (let dy = -r; dy <= r; dy++) {
        const rowOff = (y + dy) * w;
        const sRow = (dy + r) * 5;
        for (let dx = -r; dx <= r; dx++) {
          const ni = (rowOff + (x + dx)) * 4;
          const na = copy[ni + 3];
          if (na < 16) continue;

          const nr = copy[ni];
          const ng = copy[ni + 1];
          const nb = copy[ni + 2];

          const dr = nr - cr;
          const dg = ng - cg;
          const db = nb - cb;
          const rangeDistSq = (dr * dr + dg * dg + db * db) * 0.333333;
          const weight = spatial[sRow + (dx + r)] * Math.exp(-rangeDistSq * inv2SC2);

          sumW += weight;
          sumR += nr * weight;
          sumG += ng * weight;
          sumB += nb * weight;
        }
      }

      if (sumW > 0) {
        data[ci] = Math.round(sumR / sumW);
        data[ci + 1] = Math.round(sumG / sumW);
        data[ci + 2] = Math.round(sumB / sumW);
      }
    }
  }
}

/**
 * Detect dominant solid border background color (returns null if border is non-uniform or transparent).
 */
export function detectBorderBackground(
  data: Uint8ClampedArray,
  w: number,
  h: number,
): [number, number, number] | null {
  const n = w * h;
  let transparentCount = 0;
  for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 10000))) {
    if (data[i * 4 + 3] < 24) transparentCount++;
  }
  const sampled = Math.ceil(n / Math.max(1, Math.floor(n / 10000)));
  if (transparentCount / Math.max(1, sampled) > 0.08) return null;

  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const stepX = Math.max(1, Math.floor(w / 72));
  const stepY = Math.max(1, Math.floor(h / 72));
  const push = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    rs.push(data[i]);
    gs.push(data[i + 1]);
    bs.push(data[i + 2]);
  };
  for (let x = 0; x < w; x += stepX) {
    push(x, 0);
    push(x, h - 1);
  }
  for (let y = 0; y < h; y += stepY) {
    push(0, y);
    push(w - 1, y);
  }
  const br = medianOf(rs);
  const bg = medianOf(gs);
  const bb = medianOf(bs);

  let close = 0;
  for (let i = 0; i < rs.length; i++) {
    if (Math.hypot(rs[i] - br, gs[i] - bg, bs[i] - bb) < 18) close++;
  }
  return close / Math.max(1, rs.length) >= 0.85 ? [Math.round(br), Math.round(bg), Math.round(bb)] : null;
}

/**
 * Remove connected background via border flood-fill with optional tolerance.
 */
function removeConnectedBackground(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  bgRgb: [number, number, number],
  tolerance: number,
): void {
  const [br, bg, bb] = bgRgb;
  const tolSq = tolerance * tolerance * 3;
  const n = w * h;
  const visited = new Uint8Array(n);
  const stack: number[] = [];

  const trySeed = (idx: number) => {
    if (visited[idx]) return;
    const p = idx * 4;
    const dr = data[p] - br;
    const dg = data[p + 1] - bg;
    const db = data[p + 2] - bb;
    if (dr * dr + dg * dg + db * db <= tolSq) {
      visited[idx] = 1;
      stack.push(idx);
    }
  };

  for (let x = 0; x < w; x++) {
    trySeed(x);
    trySeed((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    trySeed(y * w);
    trySeed(y * w + (w - 1));
  }

  while (stack.length > 0) {
    const idx = stack.pop()!;
    data[idx * 4 + 3] = 0;
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0) trySeed(idx - 1);
    if (x < w - 1) trySeed(idx + 1);
    if (y > 0) trySeed(idx - w);
    if (y < h - 1) trySeed(idx + w);
  }
}

/**
 * Anti-alias fringe cleanup:
 *  - For transparent images: un-premultiplies / snaps semi-transparent boundary pixels
 *    (alpha < 96 -> 0, alpha >= 96 -> 255) and replaces dark halo RGB at the 1px rim
 *    with the nearest opaque interior foreground color so VTracer never emits thin gray edge paths.
 *  - For solid-background images: snaps subtle 1–2px halo pixels close to the background
 *    cleanly into either exact background color or the crisp foreground color!
 */
export function cleanupAntiAliasFringe(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  bgRgb: [number, number, number] | null,
): void {
  const n = w * h;

  if (bgRgb === null) {
    // Transparent PNG fringe cleanup: snap alpha & decontaminate rim RGB
    const src = new Uint8ClampedArray(data);
    for (let i = 0; i < n; i++) {
      const p = i * 4;
      const a = src[p + 3];
      if (a === 0 || a >= 235) continue;
      if (a < 96) {
        data[p + 3] = 0;
      } else {
        // Pull RGB from strongest opaque neighbor in 3x3 window to strip dark fringe tint
        const x = i % w;
        const y = (i - x) / w;
        let bestA = a;
        let bestR = src[p];
        let bestG = src[p + 1];
        let bestB = src[p + 2];
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= w) continue;
            const np = (ny * w + nx) * 4;
            if (src[np + 3] > bestA) {
              bestA = src[np + 3];
              bestR = src[np];
              bestG = src[np + 1];
              bestB = src[np + 2];
            }
          }
        }
        data[p] = bestR;
        data[p + 1] = bestG;
        data[p + 2] = bestB;
        data[p + 3] = 255;
      }
    }
    return;
  }

  // Solid-background fringe cleanup: pull 1px semi-blended border pixels cleanly into bg or fg
  const [br, bg, bb] = bgRgb;
  const distBg = (p: number) => Math.hypot(data[p] - br, data[p + 1] - bg, data[p + 2] - bb);

  // Snap near-background dust (distance <= 14) straight to exact background color
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    if (distBg(p) <= 14) {
      data[p] = br;
      data[p + 1] = bg;
      data[p + 2] = bb;
    }
  }

  // For pixels touching background whose color is between bg and an opaque neighbor (anti-alias rim),
  // snap pixels closer to bg -> exact bg, and pixels closer to fg -> fg neighbor color!
  const copy = new Uint8ClampedArray(data);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      const p = idx * 4;
      const d = Math.hypot(copy[p] - br, copy[p + 1] - bg, copy[p + 2] - bb);
      if (d < 1 || d > 95) continue;

      // Check if touching pure background
      const touchesBg =
        Math.hypot(copy[p - 4] - br, copy[p - 3] - bg, copy[p - 2] - bb) < 1 ||
        Math.hypot(copy[p + 4] - br, copy[p + 5] - bg, copy[p + 6] - bb) < 1 ||
        Math.hypot(copy[(idx - w) * 4] - br, copy[(idx - w) * 4 + 1] - bg, copy[(idx - w) * 4 + 2] - bb) < 1 ||
        Math.hypot(copy[(idx + w) * 4] - br, copy[(idx + w) * 4 + 1] - bg, copy[(idx + w) * 4 + 2] - bb) < 1;
      if (!touchesBg) continue;

      // Find strongest interior foreground neighbor (farthest from bg)
      let maxD = d;
      let fgR = copy[p];
      let fgG = copy[p + 1];
      let fgB = copy[p + 2];
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const np = ((y + dy) * w + (x + dx)) * 4;
          const nd = Math.hypot(copy[np] - br, copy[np + 1] - bg, copy[np + 2] - bb);
          if (nd > maxD) {
            maxD = nd;
            fgR = copy[np];
            fgG = copy[np + 1];
            fgB = copy[np + 2];
          }
        }
      }
      if (maxD > d * 1.45 && maxD > 45) {
        if (d < maxD * 0.42) {
          data[p] = br;
          data[p + 1] = bg;
          data[p + 2] = bb;
        } else {
          data[p] = fgR;
          data[p + 1] = fgG;
          data[p + 2] = fgB;
        }
      }
    }
  }
}

function normalizeHex(color: string): string {
  const c = color.trim().toUpperCase();
  if (!c.startsWith('#')) return c;
  if (c.length === 4) return `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}`;
  return c;
}

/**
 * Execute full Stage 1 preprocessing pipeline.
 */
export function runStage1Preprocessing(
  source: CanvasImageSource,
  origWidth: number,
  origHeight: number,
  opts: PreprocessOptions,
): PreprocessedResult {
  const appliedSteps: string[] = [];
  const scaleFactor = computeUpscaleFactor(origWidth, origHeight, opts.enableUpscale);
  const { width, height, imageData } = upscaleCanvas(source, origWidth, origHeight, scaleFactor);
  const data = imageData.data;

  if (scaleFactor > 1) {
    appliedSteps.push(`${scaleFactor}× Sub-Pixel Upscale`);
  }

  // Basic tonal adjustments (brightness, contrast, invert, color modes)
  let hasAlpha = false;
  const bright = (opts.brightness / 100) * 128;
  const contrastFactor = Math.pow((opts.contrast + 100) / 100, 1.5);
  const isGray = opts.colorMode === 'grayscale';
  const isBw = opts.colorMode === 'bw';
  const isSingle = opts.colorMode === 'single';

  let sr = 24;
  let sg = 24;
  let sb = 27;
  if (isSingle) {
    const hx = normalizeHex(opts.singleColor).replace('#', '');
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
    if (data[i + 3] < 240) hasAlpha = true;

    if (opts.brightness !== 0) {
      r += bright;
      g += bright;
      b += bright;
    }
    if (opts.contrast !== 0) {
      r = (r - 128) * contrastFactor + 128;
      g = (g - 128) * contrastFactor + 128;
      b = (b - 128) * contrastFactor + 128;
    }
    if (opts.invertColors) {
      r = 255 - r;
      g = 255 - g;
      b = 255 - b;
    }
    r = clampByte(r);
    g = clampByte(g);
    b = clampByte(b);

    if (isGray || isBw || isSingle) {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (isGray) {
        r = g = b = Math.round(lum);
      } else if (isBw) {
        r = g = b = lum < opts.threshold ? 0 : 255;
      } else if (isSingle) {
        if (lum < opts.threshold) {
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

  // Detect dominant border background color before denoising/cleanup
  const detectedBgRgb = detectBorderBackground(data, width, height);

  // Edge-preserving bilateral filter removes JPEG compression noise & brushed texture grain
  if (opts.enableBilateral && !isBw && !isSingle && width * height <= 2_600_000) {
    const sigma = 16 + Math.min(10, Math.max(0, opts.denoiseStrength)) * 3.5;
    applyBilateralFilter(data, width, height, sigma, 1.8);
    appliedSteps.push('Bilateral Edge-Preserving Filter');
  }

  // Anti-alias fringe cleanup (only for non-binary graphic/color inputs)
  if (opts.enableFringeCleanup && !isBw && !isSingle) {
    cleanupAntiAliasFringe(data, width, height, detectedBgRgb);
    appliedSteps.push('Anti-Alias Fringe Cleanup');
  }

  // Optional background removal (after fringe cleanup for razor-clean edges)
  if (opts.removeBackground && detectedBgRgb) {
    removeConnectedBackground(data, width, height, detectedBgRgb, opts.bgTolerance);
    hasAlpha = true;
    appliedSteps.push('Background Removed');
  }

  return {
    data,
    width,
    height,
    origWidth,
    origHeight,
    scaleFactor,
    hasAlpha,
    detectedBgRgb,
    appliedSteps,
  };
}
