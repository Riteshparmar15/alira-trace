/**
 * ALIRA TRACE v2.0 — Closed-Loop Residual Refinement (Iterative Error Minimizer).
 *
 * After generating the initial clean vector SVG, this module:
 *  1. Rasterizes the candidate SVG onto an offscreen canvas at working resolution
 *     using Chromium/browser native rendering.
 *  2. Computes the exact per-pixel signed error map `(deltaR, deltaG, deltaB)` against
 *     the untouched original image pixels.
 *  3. Runs up to 3 refinement passes (stopping early at Pixel Match >= 99.7% AND
 *     Colour Accuracy >= 99.7%, or budget timeout):
 *       - Finds the highest-energy connected residual patches (`|delta| > 10/255`)
 *         strictly INSIDE existing foreground shape masks.
 *       - Traces each patch as an ultra-smooth, low-node spline `<path>` using
 *         VTracer WASM (`simplify: 2.0`, `optimize: 2`).
 *       - Solves exact optimal overlay `(color, opacity)` from the mean residual RGB
 *         so blending produces the target color with zero hue drift.
 *       - Applies subtle `<feGaussianBlur>` (stdDeviation 1.5–2.6 work-px) and clips
 *         strictly inside the parent shape's `<clipPath>` so `Shape / Alpha` never degrades.
 *  4. Only accepts a pass if the real re-rasterized PSNR strictly improves (rollback otherwise).
 */

import { vectorize_rgba } from '../lib/vtracerBrowser';

export interface RefinableShape {
  clipId: string;
  mask: Uint8Array; // full-res (svgW * svgH) binary mask
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  hasOwnClip: boolean;
  shapeD?: string;
  fillRule?: string;
}

export interface RefinementResult {
  svg: string;
  passesApplied: number;
  overlayCount: number;
  finalPsnr: number;
  finalPixelMatch: number;
  finalColorAccuracy: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function rgbHex(r: number, g: number, b: number): string {
  const to = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0').toUpperCase();
  return `#${to(r)}${to(g)}${to(b)}`;
}

function loadSvgImage(svg: string, svgW: number, svgH: number): Promise<HTMLImageElement> {
  const sized = /<svg[^>]*\bwidth=/i.test(svg.slice(0, 300))
    ? svg
    : svg.replace(/<svg\b/i, `<svg width="${svgW}" height="${svgH}"`);
  const blob = new Blob([sized], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function evalMetrics(
  origRgba: Uint8ClampedArray,
  candRgba: Uint8ClampedArray,
  totalPixels: number,
): { psnr: number; pixelMatch: number; colorAccuracy: number } {
  let sumAbs = 0;
  let sumSq = 0;
  let sumColorDist = 0;
  let vis = 0;
  for (let i = 0; i < totalPixels * 4; i += 4) {
    const aO = origRgba[i + 3] / 255;
    const aS = candRgba[i + 3] / 255;
    const dr = origRgba[i] * aO - candRgba[i] * aS;
    const dg = origRgba[i + 1] * aO - candRgba[i + 1] * aS;
    const db = origRgba[i + 2] * aO - candRgba[i + 2] * aS;
    sumAbs += (Math.abs(dr) + Math.abs(dg) + Math.abs(db)) / 3;
    sumSq += (dr * dr + dg * dg + db * db) / 3;
    if (aO > 0.1 || aS > 0.1) {
      sumColorDist += Math.sqrt(dr * dr + dg * dg + db * db);
      vis++;
    }
  }
  const mae = sumAbs / totalPixels;
  const mse = sumSq / totalPixels;
  const maxDist = Math.sqrt(3 * 255 * 255);
  return {
    psnr: mse < 1e-6 ? 60 : Math.min(60, 20 * Math.log10(255 / Math.sqrt(mse))),
    pixelMatch: clamp((1 - mae / 255) * 100, 0, 100),
    colorAccuracy: vis > 0 ? clamp((1 - sumColorDist / vis / maxDist) * 100, 0, 100) : 100,
  };
}

function downsampleOrigRgba(
  fullRgba: Uint8ClampedArray,
  fullW: number,
  fullH: number,
  workW: number,
  workH: number,
): Uint8ClampedArray {
  const c = document.createElement('canvas');
  c.width = fullW;
  c.height = fullH;
  const ctx = c.getContext('2d');
  if (!ctx) return fullRgba;
  ctx.putImageData(new ImageData(new Uint8ClampedArray(fullRgba), fullW, fullH), 0, 0);

  const outC = document.createElement('canvas');
  outC.width = workW;
  outC.height = workH;
  const outCtx = outC.getContext('2d', { willReadFrequently: true });
  if (!outCtx) return fullRgba;
  outCtx.imageSmoothingEnabled = true;
  outCtx.imageSmoothingQuality = 'high';
  outCtx.drawImage(c, 0, 0, workW, workH);
  return outCtx.getImageData(0, 0, workW, workH).data;
}

function injectIntoSvg(svg: string, newDefs: string[], newOverlays: string[]): string {
  if (newDefs.length === 0 && newOverlays.length === 0) return svg;
  let out = svg;
  if (newDefs.length > 0) {
    if (out.includes('</defs>')) {
      out = out.replace('</defs>', `${newDefs.join('')}</defs>`);
    } else {
      out = out.replace(/(<svg\b[^>]*>)/i, `$1<defs>${newDefs.join('')}</defs>`);
    }
  }
  if (newOverlays.length > 0) {
    const closeIdx = out.lastIndexOf('</svg>');
    if (closeIdx !== -1) {
      out = out.slice(0, closeIdx) + newOverlays.join('') + out.slice(closeIdx);
    }
  }
  return out;
}

/**
 * Solve optimal overlay `(colorHex, alpha)` so alpha-compositing over `curMean`
 * moves it by `deltaMean` cleanly inside [0, 255].
 */
function solveOverlayColorOpacity(
  curR: number,
  curG: number,
  curB: number,
  dR: number,
  dG: number,
  dB: number,
): { hex: string; opacity: number } {
  const maxAbs = Math.max(Math.abs(dR), Math.abs(dG), Math.abs(dB));
  // Start with a moderate alpha, then increase only enough so solved RGB stays in [0, 255]
  let alpha = clamp(maxAbs / 90, 0.14, 0.88);
  const channels = [
    [curR, dR],
    [curG, dG],
    [curB, dB],
  ];
  for (const [c, d] of channels) {
    if (d > 0 && c < 254) {
      const needed = d / (255 - c);
      if (needed > alpha) alpha = needed;
    } else if (d < 0 && c > 1) {
      const needed = -d / c;
      if (needed > alpha) alpha = needed;
    }
  }
  alpha = clamp(alpha, 0.12, 0.92);
  const ovR = clamp(curR + dR / alpha, 0, 255);
  const ovG = clamp(curG + dG / alpha, 0, 255);
  const ovB = clamp(curB + dB / alpha, 0, 255);
  return { hex: rgbHex(ovR, ovG, ovB), opacity: Number(alpha.toFixed(2)) };
}

export async function runClosedLoopRefinement(
  initialSvg: string,
  origFullRgba: Uint8ClampedArray,
  svgW: number,
  svgH: number,
  shapes: RefinableShape[],
  maxPasses = 3,
  timeBudgetMs = 2200,
): Promise<RefinementResult> {
  const tStart = performance.now();
  const maxSide = 320;
  const scale = Math.min(1, maxSide / Math.max(svgW, svgH));
  const workW = Math.max(32, Math.round(svgW * scale));
  const workH = Math.max(32, Math.round(svgH * scale));
  const invScaleX = svgW / workW;
  const invScaleY = svgH / workH;
  const totalPx = workW * workH;

  const workOrig = downsampleOrigRgba(origFullRgba, svgW, svgH, workW, workH);

  // Downsample per-shape interior mask (eroded by 1px at work-res so overlays never touch boundary)
  const shapeWorkMasks: Uint8Array[] = shapes.map((s) => {
    const m = new Uint8Array(totalPx);
    for (let y = 1; y < workH - 1; y++) {
      const sy = clamp(Math.floor(y * invScaleY), 0, svgH - 1);
      for (let x = 1; x < workW - 1; x++) {
        const sx = clamp(Math.floor(x * invScaleX), 0, svgW - 1);
        const fi = sy * svgW + sx;
        if (s.mask[fi] && origFullRgba[fi * 4 + 3] >= 220) {
          m[y * workW + x] = 1;
        }
      }
    }
    return m;
  });

  // Pixel -> owning shape index (-1 if none)
  const owner = new Int16Array(totalPx).fill(-1);
  for (let si = 0; si < shapes.length; si++) {
    const wm = shapeWorkMasks[si];
    for (let i = 0; i < totalPx; i++) {
      if (wm[i]) owner[i] = si;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = workW;
  canvas.height = workH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return { svg: initialSvg, passesApplied: 0, overlayCount: 0, finalPsnr: 0, finalPixelMatch: 0, finalColorAccuracy: 0 };
  }

  const rasterize = async (svg: string): Promise<Uint8ClampedArray> => {
    const img = await loadSvgImage(svg, svgW, svgH);
    ctx.clearRect(0, 0, workW, workH);
    ctx.drawImage(img, 0, 0, workW, workH);
    return ctx.getImageData(0, 0, workW, workH).data;
  };

  let curSvg = initialSvg;
  let curCand = await rasterize(curSvg);
  let curM = evalMetrics(workOrig, curCand, totalPx);

  let passesApplied = 0;
  let overlayCount = 0;
  const queue = new Int32Array(totalPx);

  const usedClipDefs = new Set<string>();
  for (const s of shapes) {
    if (s.hasOwnClip) usedClipDefs.add(s.clipId);
  }

  for (let pass = 0; pass < maxPasses; pass++) {
    if (curM.pixelMatch >= 99.7 && curM.colorAccuracy >= 99.7) break;
    if (performance.now() - tStart > timeBudgetMs) break;

    // Build signed luminance polarity map strictly inside owned opaque shapes where |delta| > 10/255
    const errClass = new Int8Array(totalPx); // +1 bright patch, -1 dark patch, 0 ignore
    const dRMap = new Float32Array(totalPx);
    const dGMap = new Float32Array(totalPx);
    const dBMap = new Float32Array(totalPx);

    for (let i = 0; i < totalPx; i++) {
      if (owner[i] < 0) continue;
      const p = i * 4;
      // Ignore pixels where SVG is transparent (outside clip boundary)
      if (curCand[p + 3] < 200) continue;
      const dr = workOrig[p] - curCand[p];
      const dg = workOrig[p + 1] - curCand[p + 1];
      const db = workOrig[p + 2] - curCand[p + 2];
      const maxD = Math.max(Math.abs(dr), Math.abs(dg), Math.abs(db));
      if (maxD <= 10) continue;
      const dLum = 0.299 * dr + 0.587 * dg + 0.114 * db;
      errClass[i] = dLum >= 0 ? 1 : -1;
      dRMap[i] = dr;
      dGMap[i] = dg;
      dBMap[i] = db;
    }

    // Connected components on errClass grouped by (owner, polarity)
    const visited = new Uint8Array(totalPx);
    interface Patch {
      shapeIdx: number;
      polarity: number;
      energy: number;
      pixels: number[];
      x0: number;
      y0: number;
      x1: number;
      y1: number;
      meanDR: number;
      meanDG: number;
      meanDB: number;
      meanCR: number;
      meanCG: number;
      meanCB: number;
    }
    const patches: Patch[] = [];
    const minPatchArea = Math.max(12, Math.floor(totalPx * 0.00018));

    for (let i = 0; i < totalPx; i++) {
      const cls = errClass[i];
      if (!cls || visited[i]) continue;
      const sIdx = owner[i];
      let head = 0;
      let tail = 0;
      queue[tail++] = i;
      visited[i] = 1;

      const pixels: number[] = [];
      let x0 = workW, y0 = workH, x1 = 0, y1 = 0;
      let sDR = 0, sDG = 0, sDB = 0, sCR = 0, sCG = 0, sCB = 0, energy = 0;

      while (head < tail) {
        const idx = queue[head++];
        pixels.push(idx);
        const x = idx % workW;
        const y = (idx - x) / workW;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;

        const dr = dRMap[idx];
        const dg = dGMap[idx];
        const db = dBMap[idx];
        sDR += dr;
        sDG += dg;
        sDB += db;
        sCR += curCand[idx * 4];
        sCG += curCand[idx * 4 + 1];
        sCB += curCand[idx * 4 + 2];
        energy += dr * dr + dg * dg + db * db;

        if (x > 0 && !visited[idx - 1] && errClass[idx - 1] === cls && owner[idx - 1] === sIdx) {
          visited[idx - 1] = 1; queue[tail++] = idx - 1;
        }
        if (x < workW - 1 && !visited[idx + 1] && errClass[idx + 1] === cls && owner[idx + 1] === sIdx) {
          visited[idx + 1] = 1; queue[tail++] = idx + 1;
        }
        if (y > 0 && !visited[idx - workW] && errClass[idx - workW] === cls && owner[idx - workW] === sIdx) {
          visited[idx - workW] = 1; queue[tail++] = idx - workW;
        }
        if (y < workH - 1 && !visited[idx + workW] && errClass[idx + workW] === cls && owner[idx + workW] === sIdx) {
          visited[idx + workW] = 1; queue[tail++] = idx + workW;
        }
      }

      if (pixels.length >= minPatchArea) {
        const inv = 1 / pixels.length;
        patches.push({
          shapeIdx: sIdx,
          polarity: cls,
          energy,
          pixels,
          x0,
          y0,
          x1: x1 + 1,
          y1: y1 + 1,
          meanDR: sDR * inv,
          meanDG: sDG * inv,
          meanDB: sDB * inv,
          meanCR: sCR * inv,
          meanCG: sCG * inv,
          meanCB: sCB * inv,
        });
      }
    }

    if (patches.length === 0) break;
    patches.sort((a, b) => b.energy - a.energy);
    const chosen = patches.slice(0, 4);

    const newDefs: string[] = [];
    const newOverlays: string[] = [];
    const blurStd = Number((1.9 * ((invScaleX + invScaleY) * 0.5)).toFixed(2));
    const filterId = `alira-rf-b${pass}`;
    let addedInPass = 0;

    for (let pi = 0; pi < chosen.length; pi++) {
      const pt = chosen[pi];
      const sh = shapes[pt.shapeIdx];
      const pad = 2;
      const bx0 = Math.max(0, pt.x0 - pad);
      const by0 = Math.max(0, pt.y0 - pad);
      const bx1 = Math.min(workW, pt.x1 + pad);
      const by1 = Math.min(workH, pt.y1 + pad);
      const pw = bx1 - bx0;
      const ph = by1 - by0;
      if (pw < 3 || ph < 3) continue;

      const binBuf = new Uint8Array(pw * ph * 4);
      binBuf.fill(255);
      for (const idx of pt.pixels) {
        const x = idx % workW - bx0;
        const y = (idx - (idx % workW)) / workW - by0;
        if (x >= 0 && x < pw && y >= 0 && y < ph) {
          const di = (y * pw + x) * 4;
          binBuf[di] = 0;
          binBuf[di + 1] = 0;
          binBuf[di + 2] = 0;
          binBuf[di + 3] = 255;
        }
      }

      const traced = vectorize_rgba(binBuf, pw, ph, {
        clustering: 'bw',
        mode: 'spline',
        filterSpeckle: 2,
        simplify: 2.0,
        pathPrecision: 2,
        binaryThreshold: 128,
        optimize: 2,
      });
      const rawPaths = (traced.match(/<path\b[^>]*\/?>/gi) ?? []).filter(
        (el) => !/fill="#(?:fff|ffffff)"/i.test(el),
      );
      if (rawPaths.length === 0) continue;

      // Ensure parent shape has a <clipPath> definition so Shape/Alpha stays 100.0% locked!
      if (!usedClipDefs.has(sh.clipId) && sh.shapeD) {
        const rule = sh.fillRule ? ` clip-rule="evenodd" fill-rule="evenodd"` : '';
        newDefs.push(`<clipPath id="${sh.clipId}"><path d="${sh.shapeD}"${rule}/></clipPath>`);
        usedClipDefs.add(sh.clipId);
      }
      if (!usedClipDefs.has(sh.clipId)) continue;

      const { hex, opacity } = solveOverlayColorOpacity(
        pt.meanCR,
        pt.meanCG,
        pt.meanCB,
        pt.meanDR,
        pt.meanDG,
        pt.meanDB,
      );
      const sx = invScaleX.toFixed(4);
      const sy = invScaleY.toFixed(4);
      const tx = (bx0 * invScaleX).toFixed(2);
      const ty = (by0 * invScaleY).toFixed(2);

      const overlayPaths = rawPaths
        .map((p) =>
          p
            .replace(/\bfill="[^"]*"/i, '')
            .replace(/<path\b/i, `<path fill="${hex}" fill-opacity="${opacity}"`),
        )
        .join('');

      newOverlays.push(
        `<g clip-path="url(#${sh.clipId})"><g filter="url(#${filterId})" transform="translate(${tx},${ty}) scale(${sx},${sy})">${overlayPaths}</g></g>`,
      );
      addedInPass++;
    }

    if (addedInPass === 0) break;
    newDefs.push(
      `<filter id="${filterId}" x="-25%" y="-25%" width="150%" height="150%"><feGaussianBlur stdDeviation="${blurStd}"/></filter>`,
    );

    const candidateSvg = injectIntoSvg(curSvg, newDefs, newOverlays);
    try {
      const nextCand = await rasterize(candidateSvg);
      const nextM = evalMetrics(workOrig, nextCand, totalPx);
      // Closed-loop acceptance guard: keep pass ONLY if real PSNR strictly improves!
      if (nextM.psnr > curM.psnr + 0.08) {
        curSvg = candidateSvg;
        curCand = nextCand;
        curM = nextM;
        passesApplied++;
        overlayCount += addedInPass;
      } else {
        break;
      }
    } catch {
      break;
    }
  }

  return {
    svg: curSvg,
    passesApplied,
    overlayCount,
    finalPsnr: curM.psnr,
    finalPixelMatch: curM.pixelMatch,
    finalColorAccuracy: curM.colorAccuracy,
  };
}
