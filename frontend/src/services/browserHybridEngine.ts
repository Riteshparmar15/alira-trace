/**
 * ALIRA TRACE v2 Browser Hybrid Geometry + Gradient Engine.
 *
 * Pure TypeScript, zero backend required:
 *  1. Sub-pixel Marching Squares contour extraction (alpha OR solid-bg flood-fill)
 *  2. Exact algebraic circle/ring fitting (Kåsa least-squares -> SVG `A` arcs)
 *  3. Exact laser-straight line + G1 tangent rounded-corner (`L` / `Q`) fitting
 *     — eliminates ALL dark edge notches, stairsteps, and curve wobble at 3200% zoom!
 *  4. Multi-stop `<linearGradient>`, `<radialGradient>`, annular metallic conic chrome
 *     rings, and smooth residual spotlight/shadow overlays inside exact `<clipPath>`
 *  5. Background-gradient separation for app icons with inner glyphs
 *  6. Clipped VTracer 1.1.0 WASM fallback for organic freeform curves & multi-color logos
 */

import { vectorize_rgba } from '../lib/vtracerBrowser';
import type { RefinableShape } from './residualRefiner';

export interface HybridEngineOptions {
  reconstructGradients: boolean;
  snapGeometry: boolean;
  detail: number; // 1..10
  preserveSolidBg: boolean;
  origRgba?: Uint8ClampedArray;
}

export interface HybridEngineResult {
  svg: string;
  strategies: string[];
  gradientCount: number;
  shapes: RefinableShape[];
}

interface Point {
  x: number;
  y: number;
}

interface CircleFit {
  cx: number;
  cy: number;
  r: number;
  rmseRelErr: number;
  meanRelErr: number;
  maxRelErr: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function fmt(n: number): string {
  const s = n.toFixed(2);
  if (s.includes('.')) {
    const trimmed = s.replace(/0+$/, '').replace(/\.$/, '');
    return trimmed === '-0' ? '0' : trimmed;
  }
  return s === '-0' ? '0' : s;
}

function rgbHex(r: number, g: number, b: number): string {
  const to = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0').toUpperCase();
  return `#${to(r)}${to(g)}${to(b)}`;
}

// ---------------------------------------------------------------------------
// 1. Foreground Mask & Continuous Scalar Field (for sub-pixel Marching Squares)
// ---------------------------------------------------------------------------

function computeForeground(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
): { mask: Uint8Array; field: Float32Array; solidBgRgb: [number, number, number] | null } | null {
  const n = w * h;
  let lowAlpha = 0;
  let highAlpha = 0;
  for (let i = 0; i < n; i++) {
    const a = rgba[i * 4 + 3];
    if (a < 24) lowAlpha++;
    else if (a > 180) highAlpha++;
  }

  // Case A: Real alpha transparency — keep exact continuous alpha field (iso=0.5)
  // so vector boundaries align sub-pixel identically with the untouched source alpha!
  if (lowAlpha / n > 0.05 && highAlpha / n > 0.01) {
    const mask = new Uint8Array(n);
    const field = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const f = rgba[i * 4 + 3] / 255;
      field[i] = f;
      if (f >= 0.5) mask[i] = 1;
    }
    return { mask, field, solidBgRgb: null };
  }

  // Case B: Solid uniform background (e.g., pure black/white emblem JPEG/PNG)
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const stepX = Math.max(1, Math.floor(w / 80));
  const stepY = Math.max(1, Math.floor(h / 80));
  const addBorder = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    rs.push(rgba[i]);
    gs.push(rgba[i + 1]);
    bs.push(rgba[i + 2]);
  };
  for (let x = 0; x < w; x += stepX) {
    addBorder(x, 0);
    addBorder(x, h - 1);
  }
  for (let y = 0; y < h; y += stepY) {
    addBorder(0, y);
    addBorder(w - 1, y);
  }
  const med = (arr: number[]) => {
    const s = arr.slice().sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)] ?? 0;
  };
  const br = med(rs);
  const bg = med(gs);
  const bb = med(bs);

  let closeBorder = 0;
  for (let i = 0; i < rs.length; i++) {
    const d = Math.hypot(rs[i] - br, gs[i] - bg, bs[i] - bb);
    if (d < 16) closeBorder++;
  }
  if (closeBorder / Math.max(1, rs.length) < 0.85) {
    return null; // Full-bleed photograph or complex scene
  }

  // Flood-fill outer connected background with adaptive 50% midpoint field
  // (keeps dark chrome interiors while placing the iso=0.5 contour right on the true AA edge!)
  const distField = new Float32Array(n);
  const bgCand = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    // Per-channel RMS color distance in [0..255]
    const d = Math.hypot(rgba[p] - br, rgba[p + 1] - bg, rgba[p + 2] - bb) * 0.57735;
    distField[i] = d;
    if (d <= 14) bgCand[i] = 1;
  }

  const isOuterBg = new Uint8Array(n);
  const stack: number[] = [];
  const seed = (idx: number) => {
    if (bgCand[idx] && !isOuterBg[idx]) {
      isOuterBg[idx] = 1;
      stack.push(idx);
    }
  };
  for (let x = 0; x < w; x++) {
    seed(x);
    seed((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    seed(y * w);
    seed(y * w + (w - 1));
  }
  while (stack.length > 0) {
    const idx = stack.pop()!;
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0) seed(idx - 1);
    if (x < w - 1) seed(idx + 1);
    if (y > 0) seed(idx - w);
    if (y < h - 1) seed(idx + w);
  }

  // Estimate foreground contrast to place AA threshold fairly for both light signatures and dark chrome
  const fgSamples: number[] = [];
  const stride = Math.max(1, Math.floor(n / 8000));
  for (let i = 0; i < n; i += stride) {
    if (!isOuterBg[i] && distField[i] > 14) fgSamples.push(distField[i]);
  }
  fgSamples.sort((a, b) => a - b);
  const p25 = fgSamples.length > 0 ? fgSamples[Math.floor(fgSamples.length * 0.25)] : 120;
  const p75 = fgSamples.length > 0 ? fgSamples[Math.floor(fgSamples.length * 0.75)] : 120;
  // Use true 50% AA midpoint for crisp uniform/ink graphics; keep low threshold for fading dark chrome!
  const mid = p25 >= p75 * 0.6 ? clamp(p75 * 0.45, 16, 128) : 20;

  const mask = new Uint8Array(n);
  const field = new Float32Array(n);
  let fgCount = 0;
  for (let i = 0; i < n; i++) {
    if (!isOuterBg[i]) {
      const f = clamp(distField[i] / (2 * mid), 0, 1);
      field[i] = f;
      if (f >= 0.5) {
        mask[i] = 1;
        fgCount++;
      } else {
        // Keep faint anti-aliased edge pixels in background field for smooth sub-pixel interpolation
        field[i] = Math.min(f, 0.49);
      }
    } else {
      field[i] = clamp(distField[i] / (2 * mid), 0, 0.49);
    }
  }
  const fgRatio = fgCount / n;
  if (fgRatio < 0.005 || fgRatio > 0.92) return null;

  return { mask, field, solidBgRgb: [Math.round(br), Math.round(bg), Math.round(bb)] };
}

// ---------------------------------------------------------------------------
// 2. Sub-Pixel Marching Squares Contour Extraction (closed loops in local bbox)
// ---------------------------------------------------------------------------

function extractSubpixelLoops(
  field: Float32Array,
  fullW: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  iso = 0.5,
): Point[][] {
  const bw = x1 - x0;
  const bh = y1 - y0;
  if (bw < 3 || bh < 3) return [];

  // Sample grid with 1-px zero border padding so all loops close cleanly
  const gw = bw + 2;
  const gh = bh + 2;
  const g = new Float32Array(gw * gh);
  for (let y = 0; y < bh; y++) {
    const srcRow = (y0 + y) * fullW + x0;
    const dstRow = (y + 1) * gw + 1;
    for (let x = 0; x < bw; x++) {
      g[dstRow + x] = field[srcRow + x];
    }
  }

  // Linear interpolation along cell edge
  const interp = (a: number, b: number) => {
    const denom = b - a;
    if (Math.abs(denom) < 1e-6) return 0.5;
    return clamp((iso - a) / denom, 0.0, 1.0);
  };

  interface Seg {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    used: boolean;
  }

  // Hash map of quantized endpoints -> connected segment indices
  const segs: Seg[] = [];
  const adj = new Map<string, number[]>();
  const keyOf = (x: number, y: number) => `${Math.round(x * 16)},${Math.round(y * 16)}`;
  const addSeg = (ax: number, ay: number, bx: number, by: number) => {
    if (Math.hypot(ax - bx, ay - by) < 1e-4) return;
    const idx = segs.length;
    segs.push({ x1: ax, y1: ay, x2: bx, y2: by, used: false });
    const k1 = keyOf(ax, ay);
    const k2 = keyOf(bx, by);
    let l1 = adj.get(k1);
    if (!l1) {
      l1 = [];
      adj.set(k1, l1);
    }
    l1.push(idx);
    let l2 = adj.get(k2);
    if (!l2) {
      l2 = [];
      adj.set(k2, l2);
    }
    l2.push(idx);
  };

  const offX = x0 - 1;
  const offY = y0 - 1;

  for (let y = 0; y < gh - 1; y++) {
    for (let x = 0; x < gw - 1; x++) {
      const tl = g[y * gw + x];
      const tr = g[y * gw + x + 1];
      const br = g[(y + 1) * gw + x + 1];
      const bl = g[(y + 1) * gw + x];

      const code = (tl >= iso ? 8 : 0) | (tr >= iso ? 4 : 0) | (br >= iso ? 2 : 0) | (bl >= iso ? 1 : 0);
      if (code === 0 || code === 15) continue;

      const wx = x + offX + 0.5;
      const wy = y + offY + 0.5;
      // Edge crossings: 0=top, 1=right, 2=bottom, 3=left
      const top = { x: wx + interp(tl, tr), y: wy };
      const right = { x: wx + 1, y: wy + interp(tr, br) };
      const bottom = { x: wx + interp(bl, br), y: wy + 1 };
      const left = { x: wx, y: wy + interp(tl, bl) };

      switch (code) {
        case 1:
        case 14:
          addSeg(left.x, left.y, bottom.x, bottom.y);
          break;
        case 2:
        case 13:
          addSeg(bottom.x, bottom.y, right.x, right.y);
          break;
        case 3:
        case 12:
          addSeg(left.x, left.y, right.x, right.y);
          break;
        case 4:
        case 11:
          addSeg(top.x, top.y, right.x, right.y);
          break;
        case 6:
        case 9:
          addSeg(top.x, top.y, bottom.x, bottom.y);
          break;
        case 7:
        case 8:
          addSeg(left.x, left.y, top.x, top.y);
          break;
        case 5: {
          const avg = (tl + tr + br + bl) * 0.25;
          if (avg >= iso) {
            addSeg(left.x, left.y, top.x, top.y);
            addSeg(bottom.x, bottom.y, right.x, right.y);
          } else {
            addSeg(left.x, left.y, bottom.x, bottom.y);
            addSeg(top.x, top.y, right.x, right.y);
          }
          break;
        }
        case 10: {
          const avg = (tl + tr + br + bl) * 0.25;
          if (avg >= iso) {
            addSeg(left.x, left.y, bottom.x, bottom.y);
            addSeg(top.x, top.y, right.x, right.y);
          } else {
            addSeg(left.x, left.y, top.x, top.y);
            addSeg(bottom.x, bottom.y, right.x, right.y);
          }
          break;
        }
      }
    }
  }

  // Chain segments into closed loops
  const loops: Point[][] = [];
  for (let i = 0; i < segs.length; i++) {
    if (segs[i].used) continue;
    segs[i].used = true;
    const pts: Point[] = [
      { x: segs[i].x1, y: segs[i].y1 },
      { x: segs[i].x2, y: segs[i].y2 },
    ];
    let curX = segs[i].x2;
    let curY = segs[i].y2;
    const startKey = keyOf(segs[i].x1, segs[i].y1);

    let guard = 0;
    while (guard++ < segs.length + 2) {
      const k = keyOf(curX, curY);
      if (pts.length > 3 && k === startKey) break;
      const neighbors = adj.get(k);
      if (!neighbors) break;
      let nextIdx = -1;
      for (const ni of neighbors) {
        if (!segs[ni].used) {
          nextIdx = ni;
          break;
        }
      }
      if (nextIdx === -1) break;
      const ns = segs[nextIdx];
      ns.used = true;
      const d1 = Math.hypot(ns.x1 - curX, ns.y1 - curY);
      const d2 = Math.hypot(ns.x2 - curX, ns.y2 - curY);
      if (d1 <= d2) {
        curX = ns.x2;
        curY = ns.y2;
      } else {
        curX = ns.x1;
        curY = ns.y1;
      }
      pts.push({ x: curX, y: curY });
    }
    if (pts.length >= 6) {
      loops.push(pts);
    }
  }
  return loops;
}

function polygonArea(pts: Point[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const p1 = pts[i];
    const p2 = pts[(i + 1) % pts.length];
    area += p1.x * p2.y - p2.x * p1.y;
  }
  return Math.abs(area) * 0.5;
}

// ---------------------------------------------------------------------------
// 3. Exact Circle Fit (Kåsa Algebraic Least-Squares)
// ---------------------------------------------------------------------------

function fitCircleKasa(pts: Point[]): CircleFit | null {
  const n = pts.length;
  if (n < 24) return null;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    mx += pts[i].x;
    my += pts[i].y;
  }
  mx /= n;
  my /= n;

  // Normal equations for [2u, 2v, 1] * [uc, vc, c] = u^2 + v^2
  let s00 = 0, s01 = 0, s02 = 0, s11 = 0, s12 = 0, s22 = n;
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < n; i++) {
    const u = pts[i].x - mx;
    const v = pts[i].y - my;
    const a0 = 2 * u;
    const a1 = 2 * v;
    const rhs = u * u + v * v;
    s00 += a0 * a0;
    s01 += a0 * a1;
    s02 += a0;
    s11 += a1 * a1;
    s12 += a1;
    b0 += a0 * rhs;
    b1 += a1 * rhs;
    b2 += rhs;
  }

  // Solve 3x3 symmetric system via Cramer's rule
  const det =
    s00 * (s11 * s22 - s12 * s12) -
    s01 * (s01 * s22 - s12 * s02) +
    s02 * (s01 * s12 - s11 * s02);
  if (Math.abs(det) < 1e-6) return null;

  const uc =
    (b0 * (s11 * s22 - s12 * s12) -
      s01 * (b1 * s22 - s12 * b2) +
      s02 * (b1 * s12 - s11 * b2)) /
    det;
  const vc =
    (s00 * (b1 * s22 - s12 * b2) -
      b0 * (s01 * s22 - s12 * s02) +
      s02 * (s01 * b2 - b1 * s02)) /
    det;
  const c =
    (s00 * (s11 * b2 - b1 * s12) -
      s01 * (s01 * b2 - b1 * s02) +
      b0 * (s01 * s12 - s11 * s02)) /
    det;

  const rSq = uc * uc + vc * vc + c;
  if (rSq <= 16) return null;
  const r = Math.sqrt(rSq);
  const cx = mx + uc;
  const cy = my + vc;

  let sumErr = 0;
  let sumSq = 0;
  let maxErr = 0;
  const bins = new Uint8Array(24);
  let covered = 0;
  for (let i = 0; i < n; i++) {
    const d = Math.hypot(pts[i].x - cx, pts[i].y - cy);
    const e = Math.abs(d - r);
    sumErr += e;
    sumSq += e * e;
    if (e > maxErr) maxErr = e;
    const bi = clamp(Math.floor(((Math.atan2(pts[i].y - cy, pts[i].x - cx) + Math.PI) / (Math.PI * 2)) * 24), 0, 23);
    if (!bins[bi]) {
      bins[bi] = 1;
      covered++;
    }
  }
  if (covered < 22) return null;
  const rmse = Math.sqrt(sumSq / n);
  return { cx, cy, r, rmseRelErr: rmse / r, meanRelErr: sumErr / n / r, maxRelErr: maxErr / r };
}

function isGoodCircle(f: CircleFit | null): boolean {
  return f !== null && f.r >= 10 && f.rmseRelErr < 0.015 && f.maxRelErr <= 0.03;
}

function circlePathD(cx: number, cy: number, r: number): string {
  const x0 = cx - r;
  const x1 = cx + r;
  return `M${fmt(x0)},${fmt(cy)}A${fmt(r)},${fmt(r)} 0 1 0 ${fmt(x1)},${fmt(cy)}A${fmt(r)},${fmt(r)} 0 1 0 ${fmt(x0)},${fmt(cy)}Z`;
}

// ---------------------------------------------------------------------------
// 4. Exact Straight-Line + G1 Tangent Rounded-Corner Path Fitting (`L` / `Q`)
// ---------------------------------------------------------------------------

function perpDist(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return Math.hypot(p.x - a.x, p.y - a.y);
  return Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / len;
}

function rdpOpen(pts: Point[], eps: number): Point[] {
  if (pts.length <= 2) return pts.slice();
  let maxD = -1;
  let maxI = -1;
  const a = pts[0];
  const b = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = perpDist(pts[i], a, b);
    if (d > maxD) {
      maxD = d;
      maxI = i;
    }
  }
  if (maxD > eps && maxI !== -1) {
    const left = rdpOpen(pts.slice(0, maxI + 1), eps);
    const right = rdpOpen(pts.slice(maxI), eps);
    return left.slice(0, -1).concat(right);
  }
  return [a, b];
}

function fitLineOLS(pts: Point[]): { p0: Point; dx: number; dy: number; maxErr: number } {
  let mx = 0;
  let my = 0;
  for (const p of pts) {
    mx += p.x;
    my += p.y;
  }
  mx /= pts.length;
  my /= pts.length;

  let sxx = 0, syy = 0, sxy = 0;
  for (const p of pts) {
    const u = p.x - mx;
    const v = p.y - my;
    sxx += u * u;
    syy += v * v;
    sxy += u * v;
  }
  // Principal eigenvector of covariance matrix
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const dx = Math.cos(theta);
  const dy = Math.sin(theta);

  let maxErr = 0;
  for (const p of pts) {
    const err = Math.abs((p.x - mx) * -dy + (p.y - my) * dx);
    if (err > maxErr) maxErr = err;
  }
  return { p0: { x: mx, y: my }, dx, dy, maxErr };
}

function intersectLines(
  a: { p0: Point; dx: number; dy: number },
  b: { p0: Point; dx: number; dy: number },
): Point | null {
  const denom = a.dx * b.dy - a.dy * b.dx;
  if (Math.abs(denom) < 1e-4) return null;
  const rx = b.p0.x - a.p0.x;
  const ry = b.p0.y - a.p0.y;
  const t = (rx * b.dy - ry * b.dx) / denom;
  return { x: a.p0.x + t * a.dx, y: a.p0.y + t * a.dy };
}

function projectOntoLine(p: Point, line: { p0: Point; dx: number; dy: number }): Point {
  const t = (p.x - line.p0.x) * line.dx + (p.y - line.p0.y) * line.dy;
  return { x: line.p0.x + t * line.dx, y: line.p0.y + t * line.dy };
}

/**
 * Try fitting a closed sub-pixel contour into razor-sharp laser-straight `L` edges
 * connected by smooth G1-tangent `Q` rounded corner arcs (perfect for diamonds,
 * chevrons, rounded squares, badges, triangles, polygons, and geometric logos!).
 * Returns SVG `d` string if residual is ultra-tight, otherwise null.
 */
function tryFitGeometricLineArc(rawPts: Point[]): string | null {
  if (rawPts.length < 16) return null;

  // Deduplicate closely spaced Marching Squares points
  const pts: Point[] = [rawPts[0]];
  for (let i = 1; i < rawPts.length; i++) {
    const prev = pts[pts.length - 1];
    if (Math.hypot(rawPts[i].x - prev.x, rawPts[i].y - prev.y) >= 0.7) {
      pts.push(rawPts[i]);
    }
  }
  if (pts.length > 2 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < 0.7) {
    pts.pop();
  }
  if (pts.length < 12) return null;

  // Pick farthest pair to split closed loop safely for RDP
  let iA = 0;
  let iB = 0;
  let bestDist = -1;
  for (let i = 0; i < pts.length; i += Math.max(1, Math.floor(pts.length / 48))) {
    for (let j = i + 1; j < pts.length; j += Math.max(1, Math.floor(pts.length / 48))) {
      const d = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y);
      if (d > bestDist) {
        bestDist = d;
        iA = i;
        iB = j;
      }
    }
  }
  const rot = pts.slice(iA).concat(pts.slice(0, iA));
  const splitIdx = (iB - iA + pts.length) % pts.length;
  const h1 = rdpOpen(rot.slice(0, splitIdx + 1), 0.75);
  const h2 = rdpOpen(rot.slice(splitIdx).concat([rot[0]]), 0.75);
  const poly = h1.slice(0, -1).concat(h2.slice(0, -1));

  // If too many vertices (very organic curve like a signature), let VTracer handle it!
  if (poly.length < 3 || poly.length > 140) return null;

  // Find longest straight edges (OLS error <= 0.95 px against ALL raw contour points inside the span)
  const segLen = (i: number) => {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    return Math.hypot(b.x - a.x, b.y - a.y);
  };

  // Detect major straight segments (length >= 14 px)
  interface EdgeRun {
    startIdx: number;
    endIdx: number;
    a: Point;
    b: Point;
    line: { p0: Point; dx: number; dy: number; maxErr: number };
    len: number;
  }

  // Map each poly vertex to its nearest index along `rot`
  const polyToRot: number[] = [];
  let cursor = 0;
  for (const pv of poly) {
    let bestI = cursor;
    let bestD = Infinity;
    for (let j = cursor; j < rot.length; j++) {
      const d = Math.hypot(rot[j].x - pv.x, rot[j].y - pv.y);
      if (d < bestD) {
        bestD = d;
        bestI = j;
      }
      if (d < 0.05) break;
    }
    polyToRot.push(bestI);
    cursor = bestI;
  }

  const edges: EdgeRun[] = [];
  for (let i = 0; i < poly.length; i++) {
    const len = segLen(i);
    if (len < 12) continue;
    const r0 = polyToRot[i];
    const r1 = i + 1 < poly.length ? polyToRot[i + 1] : rot.length;
    const span = r1 > r0 ? rot.slice(r0, r1 + 1) : [poly[i], poly[(i + 1) % poly.length]];
    if (span.length < 3) continue;
    const line = fitLineOLS(span);
    if (line.maxErr <= 1.15) {
      edges.push({
        startIdx: i,
        endIdx: (i + 1) % poly.length,
        a: projectOntoLine(poly[i], line),
        b: projectOntoLine(poly[(i + 1) % poly.length], line),
        line,
        len,
      });
    }
  }

  // Merge adjacent major edges that are nearly collinear (angle diff < 3° & close offset)
  const cos3Deg = Math.cos((3 * Math.PI) / 180);
  const merged: EdgeRun[] = [];
  for (const e of edges) {
    const prev = merged[merged.length - 1];
    if (prev) {
      const dot = Math.abs(prev.line.dx * e.line.dx + prev.line.dy * e.line.dy);
      const off = Math.abs((e.a.x - prev.line.p0.x) * -prev.line.dy + (e.a.y - prev.line.p0.y) * prev.line.dx);
      if (dot >= cos3Deg && off <= 1.2) {
        prev.b = e.b;
        prev.endIdx = e.endIdx;
        prev.len += e.len;
        continue;
      }
    }
    merged.push({ ...e });
  }
  if (merged.length > 1) {
    const first = merged[0];
    const last = merged[merged.length - 1];
    const dot = Math.abs(last.line.dx * first.line.dx + last.line.dy * first.line.dy);
    const off = Math.abs((first.a.x - last.line.p0.x) * -last.line.dy + (first.a.y - last.line.p0.y) * last.line.dx);
    if (dot >= cos3Deg && off <= 1.2) {
      last.b = first.b;
      last.endIdx = first.endIdx;
      merged.shift();
    }
  }

  // Measure how much of the perimeter is explained by laser-straight edges
  let totalPerim = 0;
  for (let i = 0; i < poly.length; i++) totalPerim += segLen(i);
  const straightPerim = merged.reduce((s, e) => s + e.len, 0);

  if (merged.length >= 3 && straightPerim / Math.max(1, totalPerim) >= 0.65) {
    // Construct exact G1-tangent path: laser-straight `L` sides + smooth `Q` rounded corners!
    const cmds: string[] = [`M${fmt(merged[0].a.x)},${fmt(merged[0].a.y)}`];
    for (let i = 0; i < merged.length; i++) {
      const cur = merged[i];
      const nxt = merged[(i + 1) % merged.length];
      cmds.push(`L${fmt(cur.b.x)},${fmt(cur.b.y)}`);

      const gap = Math.hypot(nxt.a.x - cur.b.x, nxt.a.y - cur.b.y);
      if (gap > 1.2) {
        const corner = intersectLines(cur.line, nxt.line);
        // Accept exact line-intersection quadratic Bézier only when corner isn't wildly far (parallel/collinear)
        if (corner && Math.hypot(corner.x - cur.b.x, corner.y - cur.b.y) <= gap * 2.2) {
          cmds.push(`Q${fmt(corner.x)},${fmt(corner.y)} ${fmt(nxt.a.x)},${fmt(nxt.a.y)}`);
        } else {
          cmds.push(`L${fmt(nxt.a.x)},${fmt(nxt.a.y)}`);
        }
      } else {
        // Sharp corner: snap straight lines directly to exact mathematical intersection!
        const corner = intersectLines(cur.line, nxt.line);
        if (corner && Math.hypot(corner.x - cur.b.x, corner.y - cur.b.y) <= 4.0) {
          cmds[cmds.length - 1] = `L${fmt(corner.x)},${fmt(corner.y)}`;
          nxt.a = corner;
        }
      }
    }
    cmds.push('Z');
    return cmds.join(' ');
  }

  // Only return sharp polygon fallback when every raw contour point lies within 1.1px (true straight polygon!).
  // Curved strokes like handwritten signatures MUST fall through to smooth cubic Bézier tracing!
  if (poly.length <= 28) {
    let maxErr = 0;
    for (let i = 0; i < pts.length; i += Math.max(1, Math.floor(pts.length / 200))) {
      const p = pts[i];
      let best = Infinity;
      for (let k = 0; k < poly.length; k++) {
        const d = perpDist(p, poly[k], poly[(k + 1) % poly.length]);
        if (d < best) best = d;
      }
      if (best > maxErr) maxErr = best;
    }
    if (maxErr <= 1.1) {
      const dParts = [`M${fmt(poly[0].x)},${fmt(poly[0].y)}`];
      for (let i = 1; i < poly.length; i++) dParts.push(`L${fmt(poly[i].x)},${fmt(poly[i].y)}`);
      dParts.push('Z');
      return dParts.join(' ');
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// 5. Gradient Fitting (Multi-Stop Linear, Radial, Conic Chrome Ring, 2D Residual)
// ---------------------------------------------------------------------------

function fillEmptyBins(bins: Float32Array, counts: Float32Array, numBins: number): void {
  const valid: number[] = [];
  for (let i = 0; i < numBins; i++) if (counts[i] > 0) valid.push(i);
  if (valid.length === 0) return;
  for (let i = 0; i < numBins; i++) {
    if (counts[i] > 0) continue;
    let left = -1;
    let right = -1;
    for (const v of valid) {
      if (v < i) left = v;
      else if (v > i && right === -1) right = v;
    }
    if (left === -1) left = right;
    if (right === -1) right = left;
    const t = right === left ? 0 : (i - left) / (right - left);
    for (let c = 0; c < 3; c++) {
      bins[i * 3 + c] = bins[left * 3 + c] * (1 - t) + bins[right * 3 + c] * t;
    }
  }
}

interface Stop {
  t: number;
  r: number;
  g: number;
  b: number;
}

function simplifyStops(ts: number[], bins: Float32Array, tol = 2.6, maxStops = 12): Stop[] {
  const n = ts.length;
  if (n <= 2) {
    return ts.map((t, i) => ({ t, r: bins[i * 3], g: bins[i * 3 + 1], b: bins[i * 3 + 2] }));
  }
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;

  const rdp = (lo: number, hi: number) => {
    if (hi <= lo + 1) return;
    const dt = Math.max(1e-6, ts[hi] - ts[lo]);
    let bestErr = -1;
    let bestIdx = -1;
    for (let k = lo + 1; k < hi; k++) {
      const f = (ts[k] - ts[lo]) / dt;
      const dr = bins[k * 3] - (bins[lo * 3] + f * (bins[hi * 3] - bins[lo * 3]));
      const dg = bins[k * 3 + 1] - (bins[lo * 3 + 1] + f * (bins[hi * 3 + 1] - bins[lo * 3 + 1]));
      const db = bins[k * 3 + 2] - (bins[lo * 3 + 2] + f * (bins[hi * 3 + 2] - bins[lo * 3 + 2]));
      const err = Math.sqrt((dr * dr + dg * dg + db * db) / 3);
      if (err > bestErr) {
        bestErr = err;
        bestIdx = k;
      }
    }
    if (bestErr > tol && bestIdx !== -1) {
      keep[bestIdx] = 1;
      rdp(lo, bestIdx);
      rdp(bestIdx, hi);
    }
  };
  rdp(0, n - 1);

  const idxs: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) idxs.push(i);
  while (idxs.length > maxStops) {
    let worstErr = Infinity;
    let dropPos = 1;
    for (let p = 1; p < idxs.length - 1; p++) {
      const i0 = idxs[p - 1];
      const ik = idxs[p];
      const i1 = idxs[p + 1];
      const dt = Math.max(1e-6, ts[i1] - ts[i0]);
      const f = (ts[ik] - ts[i0]) / dt;
      const dr = bins[ik * 3] - (bins[i0 * 3] + f * (bins[i1 * 3] - bins[i0 * 3]));
      const dg = bins[ik * 3 + 1] - (bins[i0 * 3 + 1] + f * (bins[i1 * 3 + 1] - bins[i0 * 3 + 1]));
      const db = bins[ik * 3 + 2] - (bins[i0 * 3 + 2] + f * (bins[i1 * 3 + 2] - bins[i0 * 3 + 2]));
      const err = Math.sqrt((dr * dr + dg * dg + db * db) / 3);
      if (err < worstErr) {
        worstErr = err;
        dropPos = p;
      }
    }
    idxs.splice(dropPos, 1);
  }
  return idxs.map((i) => ({ t: ts[i], r: bins[i * 3], g: bins[i * 3 + 1], b: bins[i * 3 + 2] }));
}

function evalStops(stops: Stop[], t: number): [number, number, number] {
  if (t <= stops[0].t) return [stops[0].r, stops[0].g, stops[0].b];
  const last = stops[stops.length - 1];
  if (t >= last.t) return [last.r, last.g, last.b];
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (t >= a.t && t <= b.t) {
      const f = (t - a.t) / Math.max(1e-6, b.t - a.t);
      return [a.r + f * (b.r - a.r), a.g + f * (b.g - a.g), a.b + f * (b.b - a.b)];
    }
  }
  return [last.r, last.g, last.b];
}

function fitBestLinearGradient(
  xs: Float32Array,
  ys: Float32Array,
  rgb: Float32Array,
  numBins = 24,
): { rmse: number; x1: number; y1: number; x2: number; y2: number; ux: number; uy: number; pmin: number; pmax: number; stops: Stop[] } {
  const n = xs.length;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    cx += xs[i];
    cy += ys[i];
  }
  cx /= n;
  cy /= n;

  let bestRmse = Infinity;
  let bestAngle = 0;
  let bestPmin = 0;
  let bestPmax = 1;
  let bestBins = new Float32Array(numBins * 3);
  const bins = new Float32Array(numBins * 3);
  const cnt = new Float32Array(numBins);

  // Compute principal brightness/color axis via 2D OLS linear regression across R, G, B
  const candidateAngles: number[] = [];
  let sxx = 0, syy = 0, sxy = 0, mR = 0, mG = 0, mB = 0;
  let sxR = 0, syR = 0, sxG = 0, syG = 0, sxB = 0, syB = 0;
  for (let i = 0; i < n; i++) {
    mR += rgb[i * 3];
    mG += rgb[i * 3 + 1];
    mB += rgb[i * 3 + 2];
  }
  mR /= n;
  mG /= n;
  mB /= n;
  for (let i = 0; i < n; i++) {
    const u = xs[i] - cx;
    const v = ys[i] - cy;
    const r = rgb[i * 3] - mR;
    const g = rgb[i * 3 + 1] - mG;
    const b = rgb[i * 3 + 2] - mB;
    sxx += u * u;
    syy += v * v;
    sxy += u * v;
    sxR += u * r; syR += v * r;
    sxG += u * g; syG += v * g;
    sxB += u * b; syB += v * b;
  }
  const det = sxx * syy - sxy * sxy;
  if (Math.abs(det) > 1e-4) {
    // Fit exact 2D gradient plane for each RGB channel, pick dominant eigenvector of G^T * G
    const gRx = (syy * sxR - sxy * syR) / det;
    const gRy = (sxx * syR - sxy * sxR) / det;
    const gGx = (syy * sxG - sxy * syG) / det;
    const gGy = (sxx * syG - sxy * sxG) / det;
    const gBx = (syy * sxB - sxy * syB) / det;
    const gBy = (sxx * syB - sxy * sxB) / det;
    const jxx = gRx * gRx + gGx * gGx + gBx * gBx;
    const jyy = gRy * gRy + gGy * gGy + gBy * gBy;
    const jxy = gRx * gRy + gGx * gGy + gBx * gBy;
    if (jxx + jyy > 1e-8) {
      candidateAngles.push(0.5 * Math.atan2(2 * jxy, jxx - jyy));
    }
  }
  for (let deg = 0; deg < 180; deg += 5) {
    candidateAngles.push((deg * Math.PI) / 180);
  }

  for (const rad of candidateAngles) {
    const ux = Math.cos(rad);
    const uy = Math.sin(rad);
    let pmin = Infinity;
    let pmax = -Infinity;
    for (let i = 0; i < n; i++) {
      const p = xs[i] * ux + ys[i] * uy;
      if (p < pmin) pmin = p;
      if (p > pmax) pmax = p;
    }
    const span = Math.max(1e-4, pmax - pmin);
    bins.fill(0);
    cnt.fill(0);
    for (let i = 0; i < n; i++) {
      const t = (xs[i] * ux + ys[i] * uy - pmin) / span;
      const bi = clamp(Math.floor(t * (numBins - 1)), 0, numBins - 1);
      bins[bi * 3] += rgb[i * 3];
      bins[bi * 3 + 1] += rgb[i * 3 + 1];
      bins[bi * 3 + 2] += rgb[i * 3 + 2];
      cnt[bi] += 1;
    }
    for (let b = 0; b < numBins; b++) {
      if (cnt[b] > 0) {
        bins[b * 3] /= cnt[b];
        bins[b * 3 + 1] /= cnt[b];
        bins[b * 3 + 2] /= cnt[b];
      }
    }
    fillEmptyBins(bins, cnt, numBins);
    let sq = 0;
    for (let i = 0; i < n; i++) {
      const t = (xs[i] * ux + ys[i] * uy - pmin) / span;
      const bi = clamp(Math.floor(t * (numBins - 1)), 0, numBins - 1);
      const dr = rgb[i * 3] - bins[bi * 3];
      const dg = rgb[i * 3 + 1] - bins[bi * 3 + 1];
      const db = rgb[i * 3 + 2] - bins[bi * 3 + 2];
      sq += (dr * dr + dg * dg + db * db) / 3;
    }
    const rmse = Math.sqrt(sq / n);
    if (rmse < bestRmse) {
      bestRmse = rmse;
      bestAngle = rad;
      bestPmin = pmin;
      bestPmax = pmax;
      bestBins = bins.slice();
    }
  }

  const ux = Math.cos(bestAngle);
  const uy = Math.sin(bestAngle);
  const cProj = cx * ux + cy * uy;
  const x1 = cx + (bestPmin - cProj) * ux;
  const y1 = cy + (bestPmin - cProj) * uy;
  const x2 = cx + (bestPmax - cProj) * ux;
  const y2 = cy + (bestPmax - cProj) * uy;
  const ts = Array.from({ length: numBins }, (_, i) => i / (numBins - 1));
  // Pass 1: high-precision up to 9-stop linear gradient along principal RGB PCA axis
  const stops = simplifyStops(ts, bestBins, 1.2, 9);

  let sq = 0;
  const span = Math.max(1e-4, bestPmax - bestPmin);
  for (let i = 0; i < n; i++) {
    const t = clamp((xs[i] * ux + ys[i] * uy - bestPmin) / span, 0, 1);
    const [pr, pg, pb] = evalStops(stops, t);
    const dr = rgb[i * 3] - pr;
    const dg = rgb[i * 3 + 1] - pg;
    const db = rgb[i * 3 + 2] - pb;
    sq += (dr * dr + dg * dg + db * db) / 3;
  }
  return { rmse: Math.sqrt(sq / n), x1, y1, x2, y2, ux, uy, pmin: bestPmin, pmax: bestPmax, stops };
}

function fitBestRadialGradient(
  xs: Float32Array,
  ys: Float32Array,
  rgb: Float32Array,
  numBins = 20,
): { rmse: number; cx: number; cy: number; r: number; stops: Stop[] } {
  const n = xs.length;
  let cx0 = 0;
  let cy0 = 0;
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    cx0 += xs[i];
    cy0 += ys[i];
    lum[i] = 0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2];
  }
  cx0 /= n;
  cy0 /= n;
  const sortedLum = Array.from(lum).sort((a, b) => a - b);
  const p92 = sortedLum[Math.floor(n * 0.92)];
  const p08 = sortedLum[Math.floor(n * 0.08)];

  let hx = 0, hy = 0, hc = 0;
  let lx = 0, ly = 0, lc = 0;
  for (let i = 0; i < n; i++) {
    if (lum[i] >= p92) { hx += xs[i]; hy += ys[i]; hc++; }
    if (lum[i] <= p08) { lx += xs[i]; ly += ys[i]; lc++; }
  }
  const centers: Point[] = [{ x: cx0, y: cy0 }];
  if (hc > 0) centers.push({ x: hx / hc, y: hy / hc });
  if (lc > 0) centers.push({ x: lx / lc, y: ly / lc });

  const ts = Array.from({ length: numBins }, (_, i) => i / (numBins - 1));
  const bins = new Float32Array(numBins * 3);
  const cnt = new Float32Array(numBins);

  let bestRmse = Infinity;
  let best = { cx: cx0, cy: cy0, r: 1, stops: [{ t: 0, r: 128, g: 128, b: 128 }, { t: 1, r: 128, g: 128, b: 128 }] as Stop[] };

  for (const c of centers) {
    let rmax = 1e-4;
    for (let i = 0; i < n; i++) {
      const d = Math.hypot(xs[i] - c.x, ys[i] - c.y);
      if (d > rmax) rmax = d;
    }
    bins.fill(0);
    cnt.fill(0);
    for (let i = 0; i < n; i++) {
      const t = clamp(Math.hypot(xs[i] - c.x, ys[i] - c.y) / rmax, 0, 1);
      const bi = clamp(Math.floor(t * (numBins - 1)), 0, numBins - 1);
      bins[bi * 3] += rgb[i * 3];
      bins[bi * 3 + 1] += rgb[i * 3 + 1];
      bins[bi * 3 + 2] += rgb[i * 3 + 2];
      cnt[bi] += 1;
    }
    for (let b = 0; b < numBins; b++) {
      if (cnt[b] > 0) {
        bins[b * 3] /= cnt[b];
        bins[b * 3 + 1] /= cnt[b];
        bins[b * 3 + 2] /= cnt[b];
      }
    }
    fillEmptyBins(bins, cnt, numBins);
    const stops = simplifyStops(ts, bins, 2.6, 10);
    let sq = 0;
    for (let i = 0; i < n; i++) {
      const t = clamp(Math.hypot(xs[i] - c.x, ys[i] - c.y) / rmax, 0, 1);
      const [pr, pg, pb] = evalStops(stops, t);
      const dr = rgb[i * 3] - pr;
      const dg = rgb[i * 3 + 1] - pg;
      const db = rgb[i * 3 + 2] - pb;
      sq += (dr * dr + dg * dg + db * db) / 3;
    }
    const rmse = Math.sqrt(sq / n);
    if (rmse < bestRmse) {
      bestRmse = rmse;
      best = { cx: c.x, cy: c.y, r: rmax, stops };
    }
  }
  return { rmse: bestRmse, ...best };
}

function buildConicRingSvg(
  cx: number,
  cy: number,
  rOut: number,
  rIn: number,
  xs: Float32Array,
  ys: Float32Array,
  rgb: Float32Array,
  clipId: string,
  gradPrefix: string,
  numWedges = 24,
): { rmse: number; defs: string[]; body: string; gradCount: number } {
  const n = xs.length;
  const ring = new Float32Array(numWedges * 3);
  const cnt = new Float32Array(numWedges);

  for (let i = 0; i < n; i++) {
    let ang = Math.atan2(ys[i] - cy, xs[i] - cx);
    if (ang < 0) ang += Math.PI * 2;
    const bi = clamp(Math.floor((ang / (Math.PI * 2)) * numWedges), 0, numWedges - 1);
    ring[bi * 3] += rgb[i * 3];
    ring[bi * 3 + 1] += rgb[i * 3 + 1];
    ring[bi * 3 + 2] += rgb[i * 3 + 2];
    cnt[bi] += 1;
  }
  for (let b = 0; b < numWedges; b++) {
    if (cnt[b] > 0) {
      ring[b * 3] /= cnt[b];
      ring[b * 3 + 1] /= cnt[b];
      ring[b * 3 + 2] /= cnt[b];
    }
  }
  // Fill any empty angular bins cyclically
  for (let b = 0; b < numWedges; b++) {
    if (cnt[b] > 0) continue;
    let dL = 1;
    while (dL < numWedges && cnt[(b - dL + numWedges) % numWedges] === 0) dL++;
    let dR = 1;
    while (dR < numWedges && cnt[(b + dR) % numWedges] === 0) dR++;
    const iL = (b - dL + numWedges) % numWedges;
    const iR = (b + dR) % numWedges;
    const t = dL / (dL + dR);
    for (let c = 0; c < 3; c++) {
      ring[b * 3 + c] = ring[iL * 3 + c] * (1 - t) + ring[iR * 3 + c] * t;
    }
  }

  let sq = 0;
  const rBins = 12;
  const rRes = new Float32Array(rBins * 3);
  const rCnt = new Float32Array(rBins);
  const rSpan = Math.max(1e-4, rOut - rIn);

  for (let i = 0; i < n; i++) {
    let ang = Math.atan2(ys[i] - cy, xs[i] - cx);
    if (ang < 0) ang += Math.PI * 2;
    const pos = (ang / (Math.PI * 2)) * numWedges - 0.5;
    const b0 = ((Math.floor(pos) % numWedges) + numWedges) % numWedges;
    const b1 = (b0 + 1) % numWedges;
    const f = pos - Math.floor(pos);
    const rt = clamp((Math.hypot(xs[i] - cx, ys[i] - cy) - rIn) / rSpan, 0, 1);
    const ri = clamp(Math.floor(rt * (rBins - 1)), 0, rBins - 1);
    for (let c = 0; c < 3; c++) {
      const pred = ring[b0 * 3 + c] * (1 - f) + ring[b1 * 3 + c] * f;
      const diff = rgb[i * 3 + c] - pred;
      sq += (diff * diff) / 3;
      rRes[ri * 3 + c] += diff;
    }
    rCnt[ri] += 1;
  }
  const rmse = Math.sqrt(sq / n);

  const rPadOut = rOut + 3;
  const rPadIn = Math.max(0, rIn - 3);
  const rMid = 0.5 * (rOut + rIn);
  const step = (Math.PI * 2) / numWedges;
  const overlap = step * 0.08;

  const defs: string[] = [];
  const arcs: string[] = [];
  // Render seamlessly joined 15-degree annular arc sectors (exact circular geometry!)
  for (let i = 0; i < numWedges; i++) {
    const aStart = i * step;
    const aEnd = (i + 1) * step;
    const aMid = aStart + 0.5 * step;
    const a0d = aStart - overlap;
    const a1d = aEnd + overlap;

    // Interpolate wedge endpoints from bin centers so adjacent arcs meet with zero color jump
    const prevIdx = (i - 1 + numWedges) % numWedges;
    const nextIdx = (i + 1) % numWedges;
    const c0 = rgbHex(
      0.5 * (ring[prevIdx * 3] + ring[i * 3]),
      0.5 * (ring[prevIdx * 3 + 1] + ring[i * 3 + 1]),
      0.5 * (ring[prevIdx * 3 + 2] + ring[i * 3 + 2]),
    );
    const cM = rgbHex(ring[i * 3], ring[i * 3 + 1], ring[i * 3 + 2]);
    const c1 = rgbHex(
      0.5 * (ring[i * 3] + ring[nextIdx * 3]),
      0.5 * (ring[i * 3 + 1] + ring[nextIdx * 3 + 1]),
      0.5 * (ring[i * 3 + 2] + ring[nextIdx * 3 + 2]),
    );
    const gid = `${gradPrefix}-w${i}`;
    defs.push(
      `<linearGradient id="${gid}" gradientUnits="userSpaceOnUse" x1="${fmt(cx + rMid * Math.cos(aStart))}" y1="${fmt(cy + rMid * Math.sin(aStart))}" x2="${fmt(cx + rMid * Math.cos(aEnd))}" y2="${fmt(cy + rMid * Math.sin(aEnd))}"><stop offset="0%" stop-color="${c0}"/><stop offset="50%" stop-color="${cM}"/><stop offset="100%" stop-color="${c1}"/></linearGradient>`,
    );
    const ox0 = cx + rPadOut * Math.cos(a0d);
    const oy0 = cy + rPadOut * Math.sin(a0d);
    const ox1 = cx + rPadOut * Math.cos(a1d);
    const oy1 = cy + rPadOut * Math.sin(a1d);
    const ix0 = cx + rPadIn * Math.cos(a0d);
    const iy0 = cy + rPadIn * Math.sin(a0d);
    const ix1 = cx + rPadIn * Math.cos(a1d);
    const iy1 = cy + rPadIn * Math.sin(a1d);
    const largeArc = a1d - a0d > Math.PI ? 1 : 0;
    void aMid;
    arcs.push(
      `<path d="M${fmt(ox0)},${fmt(oy0)}A${fmt(rPadOut)},${fmt(rPadOut)} 0 ${largeArc} 1 ${fmt(ox1)},${fmt(oy1)}L${fmt(ix1)},${fmt(iy1)}A${fmt(rPadIn)},${fmt(rPadIn)} 0 ${largeArc} 0 ${fmt(ix0)},${fmt(iy0)}Z" fill="url(#${gid})"/>`,
    );
  }

  // Optional radial bevel overlay (<radialGradient>) when ring has significant inner-to-outer shading
  let gradCount = numWedges;
  let rSqSum = 0;
  for (let b = 0; b < rBins; b++) {
    if (rCnt[b] > 0) {
      rRes[b * 3] /= rCnt[b];
      rRes[b * 3 + 1] /= rCnt[b];
      rRes[b * 3 + 2] /= rCnt[b];
      rSqSum += (rRes[b * 3] ** 2 + rRes[b * 3 + 1] ** 2 + rRes[b * 3 + 2] ** 2) / 3 * rCnt[b];
    }
  }
  const radialRmse = Math.sqrt(rSqSum / Math.max(1, n));
  let bevelOverlay = '';
  if (radialRmse >= 2.2) {
    fillEmptyBins(rRes, rCnt, rBins);
    const radStops: string[] = [];
    for (let b = 0; b < rBins; b++) {
      const off = (((rIn + (b / (rBins - 1)) * rSpan) / rOut) * 100).toFixed(2);
      const dr = rRes[b * 3];
      const dg = rRes[b * 3 + 1];
      const db = rRes[b * 3 + 2];
      const mag = Math.max(Math.abs(dr), Math.abs(dg), Math.abs(db));
      if (mag < 1.5) {
        radStops.push(`<stop offset="${off}%" stop-color="#808080" stop-opacity="0"/>`);
      } else {
        const isLight = 0.299 * dr + 0.587 * dg + 0.114 * db >= 0;
        const op = clamp(mag / 140, 0.04, 0.65);
        const col = isLight ? '#FFFFFF' : '#000000';
        radStops.push(`<stop offset="${off}%" stop-color="${col}" stop-opacity="${op.toFixed(2)}"/>`);
      }
    }
    const rgid = `${gradPrefix}-bevel`;
    defs.push(
      `<radialGradient id="${rgid}" gradientUnits="userSpaceOnUse" cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(rOut)}">${radStops.join('')}</radialGradient>`,
    );
    bevelOverlay = `<circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(rOut)}" fill="url(#${rgid})"/>`;
    gradCount++;
  }

  return { rmse, defs, body: `<g clip-path="url(#${clipId})">${arcs.join('')}${bevelOverlay}</g>`, gradCount };
}

/**
 * Check whether interior pixels are smoothly varying (metallic/glossy gradient)
 * or contain crisp internal colour edges (multi-colour flat logos & app icons!).
 */
function hasSharpInternalEdges(
  rgba: Uint8ClampedArray,
  fullW: number,
  shapeMask: Uint8Array,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): boolean {
  let sharp = 0;
  let total = 0;
  const step = Math.max(1, Math.floor(Math.max(x1 - x0, y1 - y0) / 180));
  for (let y = y0 + 3; y < y1 - 3; y += step) {
    for (let x = x0 + 3; x < x1 - 3; x += step) {
      const idx = y * fullW + x;
      // Ensure all neighbors are strictly inside shape (avoid outer border!)
      if (
        !shapeMask[idx] ||
        !shapeMask[idx - 1] ||
        !shapeMask[idx + 1] ||
        !shapeMask[idx - fullW] ||
        !shapeMask[idx + fullW]
      ) {
        continue;
      }
      const p = idx * 4;
      const px = (idx + 1) * 4;
      const py = (idx + fullW) * 4;
      const gx = Math.max(
        Math.abs(rgba[p] - rgba[px]),
        Math.abs(rgba[p + 1] - rgba[px + 1]),
        Math.abs(rgba[p + 2] - rgba[px + 2]),
      );
      const gy = Math.max(
        Math.abs(rgba[p] - rgba[py]),
        Math.abs(rgba[p + 1] - rgba[py + 1]),
        Math.abs(rgba[p + 2] - rgba[py + 2]),
      );
      if (gx >= 24 || gy >= 24) sharp++;
      total++;
    }
  }
  return total > 0 && sharp / total >= 0.0025;
}

/**
 * Pass 2 — Orthogonal 2D Residual Linear Gradient.
 * Projects the signed residual `(RGB - pass1(x,y))` onto the perpendicular axis
 * `(-uy, ux)` and fits a semi-transparent `<linearGradient>` overlay clipped strictly
 * inside the shape. Only emitted if it meaningfully reduces RMSE.
 */
function fitOrthogonalResidualGradient(
  xs: Float32Array,
  ys: Float32Array,
  rgb: Float32Array,
  lin: ReturnType<typeof fitBestLinearGradient>,
  shapeD: string,
  fillRule: string,
  gradId: string,
  numBins = 16,
): { def: string; overlay: string; rmseBefore: number; rmseAfter: number; residualRgb: Float32Array } | null {
  const n = xs.length;
  const span1 = Math.max(1e-4, lin.pmax - lin.pmin);
  const ox = -lin.uy;
  const oy = lin.ux;

  let cx = 0;
  let cy = 0;
  let qmin = Infinity;
  let qmax = -Infinity;
  const res = new Float32Array(n * 3);
  const base = new Float32Array(n * 3);
  let sqBefore = 0;

  for (let i = 0; i < n; i++) {
    cx += xs[i];
    cy += ys[i];
    const t = clamp((xs[i] * lin.ux + ys[i] * lin.uy - lin.pmin) / span1, 0, 1);
    const [pr, pg, pb] = evalStops(lin.stops, t);
    base[i * 3] = pr;
    base[i * 3 + 1] = pg;
    base[i * 3 + 2] = pb;
    const dr = rgb[i * 3] - pr;
    const dg = rgb[i * 3 + 1] - pg;
    const db = rgb[i * 3 + 2] - pb;
    res[i * 3] = dr;
    res[i * 3 + 1] = dg;
    res[i * 3 + 2] = db;
    sqBefore += (dr * dr + dg * dg + db * db) / 3;
    const q = xs[i] * ox + ys[i] * oy;
    if (q < qmin) qmin = q;
    if (q > qmax) qmax = q;
  }
  const rmseBefore = Math.sqrt(sqBefore / n);
  const span2 = Math.max(1e-4, qmax - qmin);
  if (span2 < 4 || rmseBefore < 1.8) return null;

  const rBins = new Float32Array(numBins * 3);
  const bBins = new Float32Array(numBins * 3);
  const cnt = new Float32Array(numBins);
  for (let i = 0; i < n; i++) {
    const t = clamp((xs[i] * ox + ys[i] * oy - qmin) / span2, 0, 1);
    const bi = clamp(Math.floor(t * (numBins - 1)), 0, numBins - 1);
    for (let c = 0; c < 3; c++) {
      rBins[bi * 3 + c] += res[i * 3 + c];
      bBins[bi * 3 + c] += base[i * 3 + c];
    }
    cnt[bi] += 1;
  }
  for (let b = 0; b < numBins; b++) {
    if (cnt[b] > 0) {
      for (let c = 0; c < 3; c++) {
        rBins[b * 3 + c] /= cnt[b];
        bBins[b * 3 + c] /= cnt[b];
      }
    }
  }
  fillEmptyBins(rBins, cnt, numBins);
  fillEmptyBins(bBins, cnt, numBins);

  // Measure actual blended RMSE if we apply these orthogonal stops
  let sqAfter = 0;
  const outRes = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const pos = clamp((xs[i] * ox + ys[i] * oy - qmin) / span2, 0, 1) * (numBins - 1);
    const b0 = clamp(Math.floor(pos), 0, numBins - 1);
    const b1 = Math.min(numBins - 1, b0 + 1);
    const f = pos - b0;
    for (let c = 0; c < 3; c++) {
      const predDelta = rBins[b0 * 3 + c] * (1 - f) + rBins[b1 * 3 + c] * f;
      const rem = res[i * 3 + c] - predDelta;
      outRes[i * 3 + c] = rem;
      sqAfter += (rem * rem) / 3;
    }
  }
  const rmseAfter = Math.sqrt(sqAfter / n);
  if (rmseBefore - rmseAfter < 0.5) return null;

  // Simplify stops along residual delta curve to max 7 stops
  const ts = Array.from({ length: numBins }, (_, i) => i / (numBins - 1));
  const simStops = simplifyStops(ts, rBins, 1.4, 7);
  const stopTags: string[] = [];
  for (const st of simStops) {
    const bi = clamp(Math.round(st.t * (numBins - 1)), 0, numBins - 1);
    const dr = st.r;
    const dg = st.g;
    const db = st.b;
    const maxAbs = Math.max(Math.abs(dr), Math.abs(dg), Math.abs(db));
    if (maxAbs < 1.2) {
      stopTags.push(`<stop offset="${(st.t * 100).toFixed(1)}%" stop-color="#808080" stop-opacity="0"/>`);
      continue;
    }
    const cR = bBins[bi * 3];
    const cG = bBins[bi * 3 + 1];
    const cB = bBins[bi * 3 + 2];
    let alpha = clamp(maxAbs / 90, 0.08, 0.72);
    for (const [c, d] of [[cR, dr], [cG, dg], [cB, db]] as [number, number][]) {
      if (d > 0 && c < 254 && d / (255 - c) > alpha) alpha = d / (255 - c);
      if (d < 0 && c > 1 && -d / c > alpha) alpha = -d / c;
    }
    alpha = clamp(alpha, 0.08, 0.85);
    const ovHex = rgbHex(cR + dr / alpha, cG + dg / alpha, cB + db / alpha);
    stopTags.push(
      `<stop offset="${(st.t * 100).toFixed(1)}%" stop-color="${ovHex}" stop-opacity="${alpha.toFixed(2)}"/>`,
    );
  }

  cx /= n;
  cy /= n;
  const cProj = cx * ox + cy * oy;
  const x1 = cx + (qmin - cProj) * ox;
  const y1 = cy + (qmin - cProj) * oy;
  const x2 = cx + (qmax - cProj) * ox;
  const y2 = cy + (qmax - cProj) * oy;

  return {
    def: `<linearGradient id="${gradId}" gradientUnits="userSpaceOnUse" x1="${fmt(x1)}" y1="${fmt(y1)}" x2="${fmt(x2)}" y2="${fmt(y2)}">${stopTags.join('')}</linearGradient>`,
    overlay: `<path d="${shapeD}" fill="url(#${gradId})"${fillRule}/>`,
    rmseBefore,
    rmseAfter,
    residualRgb: outRes,
  };
}

/**
 * Fit smooth translucent radial spotlight / shadow overlays onto residual RGB.
 */
function fitResidualSpotlights(
  xs: Float32Array,
  ys: Float32Array,
  rgb: Float32Array,
  lin: ReturnType<typeof fitBestLinearGradient>,
  bw: number,
  bh: number,
  shapeD: string,
  fillRule: string,
  gradPrefix: string,
): { rmse: number; defs: string[]; overlays: string[] } {
  const n = xs.length;
  const span = Math.max(1e-4, lin.pmax - lin.pmin);
  const resR = new Float32Array(n);
  const resG = new Float32Array(n);
  const resB = new Float32Array(n);
  const resLum = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const t = clamp((xs[i] * lin.ux + ys[i] * lin.uy - lin.pmin) / span, 0, 1);
    const [pr, pg, pb] = evalStops(lin.stops, t);
    resR[i] = rgb[i * 3] - pr;
    resG[i] = rgb[i * 3 + 1] - pg;
    resB[i] = rgb[i * 3 + 2] - pb;
    resLum[i] = 0.299 * resR[i] + 0.587 * resG[i] + 0.114 * resB[i];
  }

  const defs: string[] = [];
  const overlays: string[] = [];
  const baseRad = Math.max(24, Math.hypot(bw, bh) * 0.28);

  for (let pass = 0; pass < 3; pass++) {
    // Pick peak residual magnitude pixel region
    let bestMag = 0;
    let bestI = 0;
    for (let i = 0; i < n; i++) {
      const m = Math.abs(resLum[i]);
      if (m > bestMag) {
        bestMag = m;
        bestI = i;
      }
    }
    if (bestMag < 10) break;

    const pcx = xs[bestI];
    const pcy = ys[bestI];
    const sign = resLum[bestI] >= 0 ? 1 : -1;

    // Average color & radius estimate of same-sign residual nearby
    let sr = 0, sg = 0, sb = 0, sc = 0;
    let rRad = baseRad;
    for (let i = 0; i < n; i++) {
      const d = Math.hypot(xs[i] - pcx, ys[i] - pcy);
      if (d <= baseRad * 0.45 && resLum[i] * sign > 0) {
        sr += resR[i];
        sg += resG[i];
        sb += resB[i];
        sc++;
      }
    }
    if (sc < 10) break;
    sr /= sc;
    sg /= sc;
    sb /= sc;

    // Solid target color + peak opacity that achieves that delta cleanly over base
    const colHex = sign > 0 ? '#FFFFFF' : '#000000';
    const deltaLum = Math.abs(0.299 * sr + 0.587 * sg + 0.114 * sb);
    const alphaPeak = clamp(deltaLum / 160, 0.08, 0.65);

    // Search best radius scale (0.4..1.4)
    let bestErr = Infinity;
    let bestR = baseRad;
    for (const mult of [0.45, 0.75, 1.1, 1.5]) {
      const rr = baseRad * mult;
      let err = 0;
      for (let i = 0; i < n; i++) {
        const d = Math.hypot(xs[i] - pcx, ys[i] - pcy) / rr;
        const fall = d < 1 ? Math.pow(1 - d, 1.6) * alphaPeak * 160 * sign : 0;
        const rem = resLum[i] - fall;
        err += rem * rem;
      }
      if (err < bestErr) {
        bestErr = err;
        bestR = rr;
      }
    }
    rRad = bestR;

    const gid = `${gradPrefix}-sp${pass}`;
    defs.push(
      `<radialGradient id="${gid}" gradientUnits="userSpaceOnUse" cx="${fmt(pcx)}" cy="${fmt(pcy)}" r="${fmt(rRad)}">` +
        `<stop offset="0%" stop-color="${colHex}" stop-opacity="${alphaPeak.toFixed(2)}"/>` +
        `<stop offset="55%" stop-color="${colHex}" stop-opacity="${(alphaPeak * 0.38).toFixed(2)}"/>` +
        `<stop offset="100%" stop-color="${colHex}" stop-opacity="0"/>` +
        `</radialGradient>`,
    );
    overlays.push(`<path d="${shapeD}" fill="url(#${gid})"${fillRule}/>`);

    // Subtract applied spotlight from residual for next pass
    for (let i = 0; i < n; i++) {
      const d = Math.hypot(xs[i] - pcx, ys[i] - pcy) / rRad;
      if (d < 1) {
        const fall = Math.pow(1 - d, 1.6) * alphaPeak * 160 * sign;
        resLum[i] -= fall;
      }
    }
  }

  let sq = 0;
  for (let i = 0; i < n; i++) sq += resLum[i] * resLum[i];
  return { rmse: Math.sqrt(sq / n), defs, overlays };
}

function renderStops(stops: Stop[]): string {
  return stops.map((s) => `<stop offset="${(s.t * 100).toFixed(1)}%" stop-color="${rgbHex(s.r, s.g, s.b)}"/>`).join('');
}

// ---------------------------------------------------------------------------
// 6. Clipped VTracer helper (for organic contours or multi-color flat logos)
// ---------------------------------------------------------------------------

function extractInnerVTracerSvg(
  rgba: Uint8ClampedArray,
  fullW: number,
  shapeMask: Uint8Array,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  medRgb: [number, number, number],
  layerDiff: number,
  dropLargestBg: boolean,
): string {
  const cw = x1 - x0;
  const ch = y1 - y0;
  const crop = new Uint8Array(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const si = (y0 + y) * fullW + (x0 + x);
      const di = (y * cw + x) * 4;
      if (shapeMask[si]) {
        crop[di] = rgba[si * 4];
        crop[di + 1] = rgba[si * 4 + 1];
        crop[di + 2] = rgba[si * 4 + 2];
        crop[di + 3] = 255;
      } else {
        crop[di] = medRgb[0];
        crop[di + 1] = medRgb[1];
        crop[di + 2] = medRgb[2];
        crop[di + 3] = 255;
      }
    }
  }
  const raw = vectorize_rgba(crop, cw, ch, {
    clustering: 'color-cluster',
    mode: 'spline',
    hierarchical: 'stacked',
    filterSpeckle: Math.max(2, Math.round(Math.sqrt(cw * ch * 0.0005))),
    colorPrecision: 7,
    layerDifference: layerDiff,
    cornerThreshold: 60,
    lengthThreshold: 3.2,
    maxIterations: 12,
    spliceThreshold: 45,
    pathPrecision: 2,
    optimize: 1,
  });
  const paths = raw.match(/<path\b[^>]*\/?>/gi) ?? [];
  const kept = dropLargestBg ? paths.slice(1) : paths;
  return `<g transform="translate(${x0},${y0})">${kept.join('')}</g>`;
}

// ---------------------------------------------------------------------------
// 6B. Clean foreground artwork extractor for gradient cards (preserves holes!)
// ---------------------------------------------------------------------------

function evalLinearAt(
  x: number,
  y: number,
  bLin: ReturnType<typeof fitBestLinearGradient>,
): [number, number, number] {
  const span = Math.max(1e-4, bLin.pmax - bLin.pmin);
  const t = clamp((x * bLin.ux + y * bLin.uy - bLin.pmin) / span, 0, 1);
  return evalStops(bLin.stops, t);
}

/**
 * Extract crisp foreground artwork sitting on top of a smooth gradient card
 * (e.g. white hollow ring/glyph on a violet→pink rounded app icon), preserving
 * inner holes cleanly so the smooth gradient shines straight through!
 */
function extractArtworkOverGradient(
  sampleRgba: Uint8ClampedArray,
  fullW: number,
  shapeMask: Uint8Array,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  bLin: ReturnType<typeof fitBestLinearGradient>,
  snapGeometry: boolean,
): { svg: string; snapped: boolean } | null {
  const cw = x1 - x0;
  const ch = y1 - y0;
  const cn = cw * ch;
  const artMask = new Uint8Array(cn);
  const artField = new Float32Array(cn);
  let fgCount = 0;

  for (let y = 0; y < ch; y++) {
    const sy = y0 + y;
    for (let x = 0; x < cw; x++) {
      const sx = x0 + x;
      const fi = sy * fullW + sx;
      if (!shapeMask[fi]) continue;
      const [br, bg, bb] = evalLinearAt(sx, sy, bLin);
      const p = fi * 4;
      const d = Math.hypot(sampleRgba[p] - br, sampleRgba[p + 1] - bg, sampleRgba[p + 2] - bb);
      const li = y * cw + x;
      artField[li] = clamp(d / 60, 0, 1);
      if (d > 30) {
        artMask[li] = 1;
        fgCount++;
      }
    }
  }
  if (fgCount < 24 || fgCount > cn * 0.85) return null;

  // Connected components inside artwork mask
  const labels = new Int32Array(cn);
  const queue = new Int32Array(cn);
  const minArea = Math.max(20, Math.floor(cn * 0.0005));
  let nextLbl = 0;
  const pieces: string[] = [];
  let snappedAny = false;

  for (let i = 0; i < cn; i++) {
    if (!artMask[i] || labels[i]) continue;
    nextLbl++;
    let head = 0, tail = 0;
    queue[tail++] = i;
    labels[i] = nextLbl;
    let px0 = cw, py0 = ch, px1 = 0, py1 = 0;
    const rs: number[] = [], gs: number[] = [], bs: number[] = [];
    while (head < tail) {
      const idx = queue[head++];
      const lx = idx % cw;
      const ly = (idx - lx) / cw;
      if (lx < px0) px0 = lx;
      if (lx > px1) px1 = lx;
      if (ly < py0) py0 = ly;
      if (ly > py1) py1 = ly;
      if (tail % 3 === 0) {
        const fi = ((y0 + ly) * fullW + (x0 + lx)) * 4;
        rs.push(sampleRgba[fi]);
        gs.push(sampleRgba[fi + 1]);
        bs.push(sampleRgba[fi + 2]);
      }
      if (lx > 0 && artMask[idx - 1] && !labels[idx - 1]) { labels[idx - 1] = nextLbl; queue[tail++] = idx - 1; }
      if (lx < cw - 1 && artMask[idx + 1] && !labels[idx + 1]) { labels[idx + 1] = nextLbl; queue[tail++] = idx + 1; }
      if (ly > 0 && artMask[idx - cw] && !labels[idx - cw]) { labels[idx - cw] = nextLbl; queue[tail++] = idx - cw; }
      if (ly < ch - 1 && artMask[idx + cw] && !labels[idx + cw]) { labels[idx + cw] = nextLbl; queue[tail++] = idx + cw; }
    }
    if (tail < minArea) continue;

    const med = (a: number[]) => {
      const s = a.slice().sort((u, v) => u - v);
      return s[Math.floor(s.length / 2)] ?? 255;
    };
    const fillHex = rgbHex(med(rs), med(gs), med(bs));

    // Check color uniformity — if multi-colored artwork, let VTracer trace it instead
    const mr = med(rs), mg = med(gs), mb = med(bs);
    let sq = 0;
    for (let k = 0; k < rs.length; k++) {
      sq += ((rs[k] - mr) ** 2 + (gs[k] - mg) ** 2 + (bs[k] - mb) ** 2) / 3;
    }
    if (rs.length > 0 && Math.sqrt(sq / rs.length) > 32) {
      return null;
    }

    // Isolate this piece's field for sub-pixel Marching Squares (preserves holes!)
    const lpx0 = Math.max(0, px0 - 2);
    const lpy0 = Math.max(0, py0 - 2);
    const lpx1 = Math.min(cw, px1 + 3);
    const lpy1 = Math.min(ch, py1 + 3);
    const localF = new Float32Array(cn);
    for (let ly = lpy0; ly < lpy1; ly++) {
      for (let lx = lpx0; lx < lpx1; lx++) {
        const idx = ly * cw + lx;
        if (labels[idx] === nextLbl) localF[idx] = artField[idx];
        else if (!artMask[idx]) localF[idx] = artField[idx];
      }
    }
    const loops = extractSubpixelLoops(localF, cw, lpx0, lpy0, lpx1, lpy1, 0.5)
      .map((pts) => ({ pts, area: polygonArea(pts) }))
      .filter((l) => l.area >= Math.max(12, tail * 0.015))
      .sort((a, b) => b.area - a.area);
    if (loops.length === 0) continue;

    const subDs: string[] = [];
    for (const lp of loops) {
      const cf = snapGeometry ? fitCircleKasa(lp.pts) : null;
      if (isGoodCircle(cf)) {
        subDs.push(circlePathD(cf!.cx + x0, cf!.cy + y0, cf!.r));
        snappedAny = true;
      } else {
        const shifted = lp.pts.map((p) => ({ x: p.x + x0, y: p.y + y0 }));
        const gf = snapGeometry ? tryFitGeometricLineArc(shifted) : null;
        if (gf) {
          subDs.push(gf);
          snappedAny = true;
        } else {
          // Smooth simplified closed spline fallback for just this artwork loop
          const rdp = rdpOpen(shifted.concat([shifted[0]]), 0.7);
          const ptsD = [`M${fmt(rdp[0].x)},${fmt(rdp[0].y)}`];
          for (let i = 1; i < rdp.length - 1; i++) {
            ptsD.push(`L${fmt(rdp[i].x)},${fmt(rdp[i].y)}`);
          }
          ptsD.push('Z');
          subDs.push(ptsD.join(' '));
        }
      }
    }
    const fr = loops.length > 1 ? ' fill-rule="evenodd"' : '';
    pieces.push(`<path d="${subDs.join(' ')}" fill="${fillHex}"${fr}/>`);
  }

  if (pieces.length === 0) return null;
  return { svg: pieces.join(''), snapped: snappedAny };
}

// ---------------------------------------------------------------------------
// 7. Public Entrypoint — hybrid-pca-vtracer-2.0
// ---------------------------------------------------------------------------

export function tryBrowserHybridVectorize(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  opts: HybridEngineOptions,
): HybridEngineResult | null {
  // Always sample colors, alpha boundaries, and gradients from the UNTOUCHED resized image
  // (never bilateral-blurred / fringe-snapped pixels) so vector edges match 100% accurately!
  const sampleRgba = opts.origRgba ?? rgba;
  const fg = computeForeground(sampleRgba, width, height);
  if (!fg) return null;

  const { mask, field, solidBgRgb } = fg;
  const n = width * height;
  const minArea = Math.max(40, Math.floor(n * 0.00012));

  // Connected component labeling (4-connected BFS)
  const labels = new Int32Array(n);
  interface Comp {
    id: number;
    area: number;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  }
  const comps: Comp[] = [];
  const queue = new Int32Array(n);
  let nextLabel = 0;

  for (let i = 0; i < n; i++) {
    if (!mask[i] || labels[i]) continue;
    nextLabel++;
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    labels[i] = nextLabel;
    let x0 = width, y0 = height, x1 = 0, y1 = 0;

    while (head < tail) {
      const idx = queue[head++];
      const x = idx % width;
      const y = (idx - x) / width;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;

      if (x > 0 && mask[idx - 1] && !labels[idx - 1]) { labels[idx - 1] = nextLabel; queue[tail++] = idx - 1; }
      if (x < width - 1 && mask[idx + 1] && !labels[idx + 1]) { labels[idx + 1] = nextLabel; queue[tail++] = idx + 1; }
      if (y > 0 && mask[idx - width] && !labels[idx - width]) { labels[idx - width] = nextLabel; queue[tail++] = idx - width; }
      if (y < height - 1 && mask[idx + width] && !labels[idx + width]) { labels[idx + width] = nextLabel; queue[tail++] = idx + width; }
    }

    if (tail >= minArea) {
      comps.push({ id: nextLabel, area: tail, x0, y0, x1: x1 + 1, y1: y1 + 1 });
    }
  }

  // Only use hybrid engine for clean graphics/logos/emblems (1..48 foreground shapes)
  if (comps.length < 1 || comps.length > 48) return null;

  const defs: string[] = [];
  const body: string[] = [];
  const strategySet = new Set<string>(['Clean Shape Extraction']);
  const refinableShapes: RefinableShape[] = [];
  let gradientCount = 0;

  if (solidBgRgb && opts.preserveSolidBg) {
    body.push(`<rect x="0" y="0" width="${width}" height="${height}" fill="${rgbHex(solidBgRgb[0], solidBgRgb[1], solidBgRgb[2])}"/>`);
  }

  const detail = clamp(Math.round(opts.detail), 1, 10);
  const solidTol = 5.5 - detail * 0.25;
  const gradTol = 12.5 - detail * 0.4;
  const fineLayerDiff = Math.max(3, Math.round(13 - detail * 0.9));

  let shapeNum = 0;
  for (const comp of comps) {
    const pad = 4;
    const x0 = Math.max(0, comp.x0 - pad);
    const y0 = Math.max(0, comp.y0 - pad);
    const x1 = Math.min(width, comp.x1 + pad);
    const y1 = Math.min(height, comp.y1 + pad);
    const bw = x1 - x0;
    const bh = y1 - y0;

    // Build isolated component mask + local smooth field
    const compMask = new Uint8Array(n);
    const compField = new Float32Array(n);
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const idx = y * width + x;
        if (labels[idx] === comp.id) {
          compMask[idx] = 1;
          compField[idx] = field[idx];
        } else if (!mask[idx]) {
          compField[idx] = field[idx];
        }
      }
    }

    // Extract sub-pixel closed contours (outer + any holes)
    const rawLoops = extractSubpixelLoops(compField, width, x0, y0, x1, y1, 0.5);
    const loops = rawLoops
      .map((pts) => ({ pts, area: polygonArea(pts) }))
      .filter((l) => l.area >= Math.max(20, comp.area * 0.01))
      .sort((a, b) => b.area - a.area);
    if (loops.length === 0) continue;

    shapeNum++;
    const outer = loops[0];
    const holes = loops.slice(1);

    const outCircle = opts.snapGeometry ? fitCircleKasa(outer.pts) : null;
    const outIsCircle = isGoodCircle(outCircle);
    const holeCircles = holes.map((hl) => (opts.snapGeometry ? fitCircleKasa(hl.pts) : null));

    let isAnnularRing = false;
    let ringGeom = { cx: 0, cy: 0, rOut: 0, rIn: 0 };
    const subPaths: string[] = [];

    if (outIsCircle && holes.length === 1 && isGoodCircle(holeCircles[0])) {
      const oc = outCircle!;
      const hc = holeCircles[0]!;
      const cDist = Math.hypot(oc.cx - hc.cx, oc.cy - hc.cy);
      if (cDist <= Math.max(4, 0.06 * oc.r) && hc.r < oc.r * 0.985) {
        isAnnularRing = true;
        ringGeom = {
          cx: 0.5 * (oc.cx + hc.cx),
          cy: 0.5 * (oc.cy + hc.cy),
          rOut: oc.r,
          rIn: hc.r,
        };
        subPaths.push(circlePathD(ringGeom.cx, ringGeom.cy, ringGeom.rOut));
        subPaths.push(circlePathD(ringGeom.cx, ringGeom.cy, ringGeom.rIn));
        strategySet.add('Exact Circle/Arc Geometry');
      } else {
        subPaths.push(circlePathD(oc.cx, oc.cy, oc.r));
        subPaths.push(circlePathD(hc.cx, hc.cy, hc.r));
        strategySet.add('Exact Circle/Arc Geometry');
      }
    } else if (outIsCircle && holes.length === 0) {
      subPaths.push(circlePathD(outCircle!.cx, outCircle!.cy, outCircle!.r));
      strategySet.add('Exact Circle/Arc Geometry');
    } else {
      const fittedOuter = opts.snapGeometry ? tryFitGeometricLineArc(outer.pts) : null;
      if (fittedOuter) {
        subPaths.push(fittedOuter);
        strategySet.add('Laser-Straight Edge & Corner Fit');
      } else {
        // Fallback to clean VTracer binary spline on just this shape mask
        const cw = bw;
        const ch = bh;
        const binBuf = new Uint8Array(cw * ch * 4);
        for (let y = 0; y < ch; y++) {
          for (let x = 0; x < cw; x++) {
            const isFg = compMask[(y0 + y) * width + (x0 + x)] === 1;
            const di = (y * cw + x) * 4;
            const v = isFg ? 0 : 255;
            binBuf[di] = v;
            binBuf[di + 1] = v;
            binBuf[di + 2] = v;
            binBuf[di + 3] = 255;
          }
        }
        const binSvg = vectorize_rgba(binBuf, cw, ch, {
          clustering: 'bw',
          mode: 'spline',
          filterSpeckle: 2,
          cornerThreshold: 46,
          lengthThreshold: 2.6,
          maxIterations: 12,
          pathPrecision: 2,
          binaryThreshold: 128,
          optimize: 1,
        });
        const binPaths = binSvg.match(/<path\b[^>]*\/?>/gi) ?? [];
        const inner = binPaths.filter((p) => !/fill="#(?:fff|ffffff)"/i.test(p));
        if (inner.length === 0) continue;

        const sSampleRs: number[] = [];
        const sSampleGs: number[] = [];
        const sSampleBs: number[] = [];
        const sStride = Math.max(1, Math.floor(Math.sqrt(comp.area / 2400)));
        for (let y = y0; y < y1; y += sStride) {
          for (let x = x0; x < x1; x += sStride) {
            const idx = y * width + x;
            if (!compMask[idx]) continue;
            if (solidBgRgb === null && sampleRgba[idx * 4 + 3] < 210) continue;
            sSampleRs.push(sampleRgba[idx * 4]);
            sSampleGs.push(sampleRgba[idx * 4 + 1]);
            sSampleBs.push(sampleRgba[idx * 4 + 2]);
          }
        }
        const qMed = (arr: number[], q = 0.5) => {
          if (arr.length === 0) return 18;
          const s = arr.slice().sort((a, b) => a - b);
          return s[Math.floor(s.length * q)] ?? 18;
        };
        const mR = qMed(sSampleRs, 0.5);
        const mG = qMed(sSampleGs, 0.5);
        const mB = qMed(sSampleBs, 0.5);
        let sSq = 0;
        for (let i = 0; i < sSampleRs.length; i++) {
          const dr = sSampleRs[i] - mR;
          const dg = sSampleGs[i] - mG;
          const db = sSampleBs[i] - mB;
          sSq += (dr * dr + dg * dg + db * db) / 3;
        }
        const quickSolidRmse = sSampleRs.length > 0 ? Math.sqrt(sSq / sSampleRs.length) : 0;
        const fillRatio = comp.area / Math.max(1, bw * bh);

        if (fillRatio < 0.35 || quickSolidRmse <= solidTol + 2 || !opts.reconstructGradients) {
          const fillHex = rgbHex(qMed(sSampleRs, 0.4), qMed(sSampleGs, 0.4), qMed(sSampleBs, 0.4));
          const colored = inner.map((p) => p.replace(/fill="[^"]*"/i, `fill="${fillHex}"`));
          body.push(`<g transform="translate(${x0},${y0})">${colored.join('')}</g>`);
          strategySet.add('Cubic Bézier Fitting');
          continue;
        }

        // Large rounded-corner logo / gradient app-icon card
        const clipIdBin = `alira-cb${shapeNum}`;
        const gradIdBin = `alira-gb${shapeNum}`;
        const binClipPath = inner
          .map((p) => p.replace(/fill="[^"]*"/i, '').replace(/<path\b/, `<path clip-rule="evenodd" transform="translate(${x0},${y0})"`))
          .join('');
        defs.push(`<clipPath id="${clipIdBin}">${binClipPath}</clipPath>`);

        const bxL2: number[] = [];
        const byL2: number[] = [];
        const brgbL2: number[] = [];
        const bandR2 = Math.max(10, Math.round(Math.min(bw, bh) * 0.14));
        const bStride2 = Math.max(1, Math.floor(Math.min(bw, bh) / 80));
        const er2 = Math.min(bw, bh) >= 40 ? 2 : 1;
        for (let y = y0 + er2; y < y1 - er2; y += bStride2) {
          for (let x = x0 + er2; x < x1 - er2; x += bStride2) {
            const idx = y * width + x;
            if (!compMask[idx]) continue;
            if (solidBgRgb === null && sampleRgba[idx * 4 + 3] < 210) continue;
            const inBand = y - comp.y0 < bandR2 || comp.y1 - 1 - y < bandR2 || x - comp.x0 < bandR2 || comp.x1 - 1 - x < bandR2;
            if (!inBand) continue;
            if (!compMask[idx - er2] || !compMask[idx + er2] || !compMask[idx - er2 * width] || !compMask[idx + er2 * width]) continue;
            bxL2.push(x);
            byL2.push(y);
            brgbL2.push(sampleRgba[idx * 4], sampleRgba[idx * 4 + 1], sampleRgba[idx * 4 + 2]);
          }
        }
        let useBgGrad2 = false;
        let bgFill2 = `fill="${rgbHex(mR, mG, mB)}"`;
        let bLinRef: ReturnType<typeof fitBestLinearGradient> | null = null;
        if (bxL2.length >= 120) {
          const bandRgb2 = new Float32Array(brgbL2);
          const bmR = qMed(bxL2.map((_, i) => brgbL2[i * 3]), 0.5);
          const bmG = qMed(bxL2.map((_, i) => brgbL2[i * 3 + 1]), 0.5);
          const bmB = qMed(bxL2.map((_, i) => brgbL2[i * 3 + 2]), 0.5);
          let bsq = 0;
          for (let i = 0; i < bxL2.length; i++) {
            const dr = bandRgb2[i * 3] - bmR;
            const dg = bandRgb2[i * 3 + 1] - bmG;
            const db = bandRgb2[i * 3 + 2] - bmB;
            bsq += (dr * dr + dg * dg + db * db) / 3;
          }
          if (Math.sqrt(bsq / bxL2.length) > 10.0) {
            const bLin = fitBestLinearGradient(new Float32Array(bxL2), new Float32Array(byL2), bandRgb2);
            if (bLin.rmse <= 6.5) {
              const corners = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]];
              let gMin = Infinity;
              let gMax = -Infinity;
              for (const [cxp, cyp] of corners) {
                const pv = cxp * bLin.ux + cyp * bLin.uy;
                if (pv < gMin) gMin = pv;
                if (pv > gMax) gMax = pv;
              }
              const cxb = 0.5 * (x0 + x1);
              const cyb = 0.5 * (y0 + y1);
              const ccp = cxb * bLin.ux + cyb * bLin.uy;
              defs.push(
                `<linearGradient id="${gradIdBin}" gradientUnits="userSpaceOnUse" x1="${fmt(cxb + (gMin - ccp) * bLin.ux)}" y1="${fmt(cyb + (gMin - ccp) * bLin.uy)}" x2="${fmt(cxb + (gMax - ccp) * bLin.ux)}" y2="${fmt(cyb + (gMax - ccp) * bLin.uy)}">${renderStops(bLin.stops)}</linearGradient>`,
              );
              bgFill2 = `fill="url(#${gradIdBin})"`;
              useBgGrad2 = true;
              bLinRef = bLin;
              gradientCount++;
              strategySet.add('2D Multi-Layer Gradient');
            }
          }
        }

        // Preserve hollow inner artwork cleanly over the gradient card!
        let innerArtSvg: string | null = null;
        if (useBgGrad2 && bLinRef) {
          const art = extractArtworkOverGradient(
            sampleRgba,
            width,
            compMask,
            x0,
            y0,
            x1,
            y1,
            bLinRef,
            opts.snapGeometry,
          );
          if (art) {
            innerArtSvg = art.svg;
            if (art.snapped) strategySet.add('Exact Circle/Arc Geometry');
          }
        }
        if (!innerArtSvg) {
          innerArtSvg = extractInnerVTracerSvg(
            sampleRgba,
            width,
            compMask,
            x0,
            y0,
            x1,
            y1,
            [mR, mG, mB],
            fineLayerDiff,
            useBgGrad2,
          );
        }

        const bgBase = inner.map((p) => p.replace(/fill="[^"]*"/i, bgFill2)).join('');
        body.push(`<g clip-path="url(#${clipIdBin})"><g transform="translate(${x0},${y0})">${bgBase}</g>${innerArtSvg}</g>`);
        refinableShapes.push({ clipId: clipIdBin, mask: compMask, x0, y0, x1, y1, hasOwnClip: true });
        strategySet.add('Razor-Sharp Edge Clipping');
        strategySet.add('Cubic Bézier Fitting');
        continue;
      }

      for (let hi = 0; hi < holes.length; hi++) {
        if (isGoodCircle(holeCircles[hi])) {
          subPaths.push(circlePathD(holeCircles[hi]!.cx, holeCircles[hi]!.cy, holeCircles[hi]!.r));
          strategySet.add('Exact Circle/Arc Geometry');
        } else {
          const fh = opts.snapGeometry ? tryFitGeometricLineArc(holes[hi].pts) : null;
          if (fh) subPaths.push(fh);
        }
      }
    }

    const shapeD = subPaths.join(' ');
    if (!shapeD) continue;
    const fillRule = holes.length > 0 ? ' fill-rule="evenodd"' : '';
    const clipRule = holes.length > 0 ? ' clip-rule="evenodd" fill-rule="evenodd"' : '';

    // Collect strictly eroded interior pixels from UNTOUCHED sampleRgba
    const erodeR = Math.min(bw, bh) >= 40 ? 2 : 1;
    const sxList: number[] = [];
    const syList: number[] = [];
    const stride = Math.max(1, Math.floor(Math.sqrt(comp.area / 14000)));
    for (let y = y0 + erodeR; y < y1 - erodeR; y += stride) {
      for (let x = x0 + erodeR; x < x1 - erodeR; x += stride) {
        const idx = y * width + x;
        if (!compMask[idx]) continue;
        if (solidBgRgb === null && sampleRgba[idx * 4 + 3] < 210) continue;
        if (
          !compMask[idx - erodeR] ||
          !compMask[idx + erodeR] ||
          !compMask[idx - erodeR * width] ||
          !compMask[idx + erodeR * width]
        ) {
          continue;
        }
        sxList.push(x);
        syList.push(y);
      }
    }
    if (sxList.length < 24) {
      for (let y = y0; y < y1; y += stride) {
        for (let x = x0; x < x1; x += stride) {
          const idx = y * width + x;
          if (compMask[idx]) {
            sxList.push(x);
            syList.push(y);
          }
        }
      }
    }
    if (sxList.length === 0) continue;

    const sn = sxList.length;
    const xs = new Float32Array(sn);
    const ys = new Float32Array(sn);
    const sRgb = new Float32Array(sn * 3);
    const rsArr: number[] = [];
    const gsArr: number[] = [];
    const bsArr: number[] = [];
    for (let i = 0; i < sn; i++) {
      xs[i] = sxList[i];
      ys[i] = syList[i];
      const pi = (syList[i] * width + sxList[i]) * 4;
      sRgb[i * 3] = sampleRgba[pi];
      sRgb[i * 3 + 1] = sampleRgba[pi + 1];
      sRgb[i * 3 + 2] = sampleRgba[pi + 2];
      rsArr.push(sampleRgba[pi]);
      gsArr.push(sampleRgba[pi + 1]);
      bsArr.push(sampleRgba[pi + 2]);
    }
    const med = (a: number[]) => {
      const s = a.slice().sort((x, y) => x - y);
      return s[Math.floor(s.length / 2)] ?? 0;
    };
    const medRgb: [number, number, number] = [med(rsArr), med(gsArr), med(bsArr)];

    let sqSolid = 0;
    for (let i = 0; i < sn; i++) {
      const dr = sRgb[i * 3] - medRgb[0];
      const dg = sRgb[i * 3 + 1] - medRgb[1];
      const db = sRgb[i * 3 + 2] - medRgb[2];
      sqSolid += (dr * dr + dg * dg + db * db) / 3;
    }
    const solidRmse = Math.sqrt(sqSolid / sn);
    const clipId = `alira-c${shapeNum}`;
    const gradId = `alira-g${shapeNum}`;

    if (!opts.reconstructGradients || solidRmse <= solidTol) {
      if (outIsCircle && holes.length === 0) {
        body.push(
          `<circle cx="${fmt(outCircle!.cx)}" cy="${fmt(outCircle!.cy)}" r="${fmt(outCircle!.r)}" fill="${rgbHex(medRgb[0], medRgb[1], medRgb[2])}"/>`,
        );
      } else {
        body.push(`<path d="${shapeD}" fill="${rgbHex(medRgb[0], medRgb[1], medRgb[2])}"${fillRule}/>`);
      }
      refinableShapes.push({ clipId, mask: compMask, x0, y0, x1, y1, hasOwnClip: false, shapeD, fillRule });
      continue;
    }

    const lin = fitBestLinearGradient(xs, ys, sRgb);
    const rad = fitBestRadialGradient(xs, ys, sRgb);

    // 1. Annular Metallic Ring: 24 seamless 15° arc segments + optional radial bevel overlay!
    // CRITICAL: `<clipPath>` uses `clip-rule="evenodd"` so the inner hole is ACTUALLY punched out!
    if (isAnnularRing) {
      const conic = buildConicRingSvg(
        ringGeom.cx,
        ringGeom.cy,
        ringGeom.rOut,
        ringGeom.rIn,
        xs,
        ys,
        sRgb,
        clipId,
        gradId,
        24, // Every 15° around the ring perimeter
      );
      if (conic.rmse + 0.4 < Math.min(lin.rmse, rad.rmse)) {
        defs.push(`<clipPath id="${clipId}"><path d="${shapeD}" clip-rule="evenodd" fill-rule="evenodd"/></clipPath>`);
        defs.push(...conic.defs);
        body.push(conic.body);
        gradientCount += conic.gradCount;
        strategySet.add('15° Metallic Ring Arcs');
        refinableShapes.push({ clipId, mask: compMask, x0, y0, x1, y1, hasOwnClip: true });
        continue;
      }
    }

    const sharpInner = hasSharpInternalEdges(sampleRgba, width, compMask, x0, y0, x1, y1);
    const bestGradRmse = Math.min(lin.rmse, rad.rmse);

    // 2. Smooth 2D Multi-Layer Gradient for Filled Shapes (bars, arrows, diamonds, polygons)
    if (!sharpInner) {
      const useRadial = rad.rmse + 0.6 < lin.rmse && bestGradRmse <= gradTol;
      if (useRadial) {
        defs.push(
          `<radialGradient id="${gradId}" gradientUnits="userSpaceOnUse" cx="${fmt(rad.cx)}" cy="${fmt(rad.cy)}" r="${fmt(rad.r)}">${renderStops(rad.stops)}</radialGradient>`,
        );
        if (outIsCircle && holes.length === 0) {
          body.push(`<circle cx="${fmt(outCircle!.cx)}" cy="${fmt(outCircle!.cy)}" r="${fmt(outCircle!.r)}" fill="url(#${gradId})"/>`);
        } else {
          body.push(`<path d="${shapeD}" fill="url(#${gradId})"${fillRule}/>`);
        }
        gradientCount++;
        strategySet.add('2D Multi-Layer Gradient');
        refinableShapes.push({ clipId, mask: compMask, x0, y0, x1, y1, hasOwnClip: false, shapeD, fillRule });
        continue;
      }

      // Pass 1: High-precision up to 9-stop linear gradient along principal RGB PCA axis
      defs.push(
        `<linearGradient id="${gradId}" gradientUnits="userSpaceOnUse" x1="${fmt(lin.x1)}" y1="${fmt(lin.y1)}" x2="${fmt(lin.x2)}" y2="${fmt(lin.y2)}">${renderStops(lin.stops)}</linearGradient>`,
      );
      gradientCount++;
      const layers: string[] = [];
      let needsClip = false;

      // Pass 2: Orthogonal residual linear gradient overlay inside the same clipPath
      const ortho = fitOrthogonalResidualGradient(
        xs,
        ys,
        sRgb,
        lin,
        shapeD,
        fillRule,
        `${gradId}-o`,
      );
      if (ortho) {
        defs.push(ortho.def);
        layers.push(ortho.overlay);
        gradientCount++;
        needsClip = true;
        strategySet.add('2D Multi-Layer Gradient');
      } else {
        strategySet.add('9-Stop PCA Gradient');
      }

      // Optional residual spotlights if significant 2D glint/bevel error remains
      const curRmse = ortho ? ortho.rmseAfter : lin.rmse;
      if (curRmse > 4.2) {
        const spot = fitResidualSpotlights(xs, ys, sRgb, lin, bw, bh, shapeD, fillRule, gradId);
        if (spot.defs.length > 0 && spot.rmse + 0.4 < curRmse) {
          defs.push(...spot.defs);
          layers.push(...spot.overlays);
          gradientCount += spot.defs.length;
          needsClip = true;
        }
      }

      if (needsClip) {
        defs.push(`<clipPath id="${clipId}"><path d="${shapeD}"${clipRule}/></clipPath>`);
        body.push(
          `<g clip-path="url(#${clipId})"><path d="${shapeD}" fill="url(#${gradId})"${fillRule}/>${layers.join('')}</g>`,
        );
        refinableShapes.push({ clipId, mask: compMask, x0, y0, x1, y1, hasOwnClip: true });
      } else if (outIsCircle && holes.length === 0) {
        body.push(`<circle cx="${fmt(outCircle!.cx)}" cy="${fmt(outCircle!.cy)}" r="${fmt(outCircle!.r)}" fill="url(#${gradId})"/>`);
        refinableShapes.push({ clipId, mask: compMask, x0, y0, x1, y1, hasOwnClip: false, shapeD, fillRule });
      } else {
        body.push(`<path d="${shapeD}" fill="url(#${gradId})"${fillRule}/>`);
        refinableShapes.push({ clipId, mask: compMask, x0, y0, x1, y1, hasOwnClip: false, shapeD, fillRule });
      }
      continue;
    }

    // 3. Multi-color logo or gradient app-icon card with crisp inner glyphs
    let useBgGrad = false;
    let bgFillAttr = `fill="${rgbHex(medRgb[0], medRgb[1], medRgb[2])}"`;
    let bLinMain: ReturnType<typeof fitBestLinearGradient> | null = null;
    const bandR = Math.max(8, Math.round(Math.min(bw, bh) * 0.14));
    const bxL: number[] = [];
    const byL: number[] = [];
    const brgbL: number[] = [];
    const bStride = Math.max(1, Math.floor(Math.min(bw, bh) / 80));
    for (let y = y0 + erodeR; y < y1 - erodeR; y += bStride) {
      for (let x = x0 + erodeR; x < x1 - erodeR; x += bStride) {
        const idx = y * width + x;
        if (!compMask[idx]) continue;
        if (solidBgRgb === null && sampleRgba[idx * 4 + 3] < 210) continue;
        const inTop = y - comp.y0 < bandR;
        const inBot = comp.y1 - 1 - y < bandR;
        const inLeft = x - comp.x0 < bandR;
        const inRight = comp.x1 - 1 - x < bandR;
        if (!inTop && !inBot && !inLeft && !inRight) continue;
        if (!compMask[idx - erodeR] || !compMask[idx + erodeR] || !compMask[idx - erodeR * width] || !compMask[idx + erodeR * width]) continue;
        bxL.push(x);
        byL.push(y);
        brgbL.push(sampleRgba[idx * 4], sampleRgba[idx * 4 + 1], sampleRgba[idx * 4 + 2]);
      }
    }
    if (opts.reconstructGradients && bxL.length >= 120) {
      const bXs = new Float32Array(bxL);
      const bYs = new Float32Array(byL);
      const bandRgbArr = new Float32Array(brgbL);
      const bmR = med(bxL.map((_, i) => brgbL[i * 3]));
      const bmG = med(bxL.map((_, i) => brgbL[i * 3 + 1]));
      const bmB = med(bxL.map((_, i) => brgbL[i * 3 + 2]));
      let bsq = 0;
      for (let i = 0; i < bxL.length; i++) {
        const dr = bandRgbArr[i * 3] - bmR;
        const dg = bandRgbArr[i * 3 + 1] - bmG;
        const db = bandRgbArr[i * 3 + 2] - bmB;
        bsq += (dr * dr + dg * dg + db * db) / 3;
      }
      if (Math.sqrt(bsq / bxL.length) > 10.0) {
        const bLin = fitBestLinearGradient(bXs, bYs, bandRgbArr);
        if (bLin.rmse <= 6.0) {
          const corners = [
            [x0, y0],
            [x1, y0],
            [x0, y1],
            [x1, y1],
          ];
          let gMin = Infinity;
          let gMax = -Infinity;
          for (const [cxp, cyp] of corners) {
            const p = cxp * bLin.ux + cyp * bLin.uy;
            if (p < gMin) gMin = p;
            if (p > gMax) gMax = p;
          }
          const cxb = 0.5 * (x0 + x1);
          const cyb = 0.5 * (y0 + y1);
          const ccp = cxb * bLin.ux + cyb * bLin.uy;
          defs.push(
            `<linearGradient id="${gradId}" gradientUnits="userSpaceOnUse" x1="${fmt(cxb + (gMin - ccp) * bLin.ux)}" y1="${fmt(cyb + (gMin - ccp) * bLin.uy)}" x2="${fmt(cxb + (gMax - ccp) * bLin.ux)}" y2="${fmt(cyb + (gMax - ccp) * bLin.uy)}">${renderStops(bLin.stops)}</linearGradient>`,
          );
          bgFillAttr = `fill="url(#${gradId})"`;
          useBgGrad = true;
          bLinMain = bLin;
          gradientCount++;
          strategySet.add('2D Multi-Layer Gradient');
        }
      }
    }

    defs.push(`<clipPath id="${clipId}"><path d="${shapeD}"${clipRule}/></clipPath>`);
    let innerSvg: string | null = null;
    if (useBgGrad && bLinMain) {
      const art = extractArtworkOverGradient(
        sampleRgba,
        width,
        compMask,
        x0,
        y0,
        x1,
        y1,
        bLinMain,
        opts.snapGeometry,
      );
      if (art) {
        innerSvg = art.svg;
        if (art.snapped) strategySet.add('Exact Circle/Arc Geometry');
      }
    }
    if (!innerSvg) {
      innerSvg = extractInnerVTracerSvg(
        sampleRgba,
        width,
        compMask,
        x0,
        y0,
        x1,
        y1,
        medRgb,
        fineLayerDiff,
        useBgGrad,
      );
    }
    body.push(
      `<g clip-path="url(#${clipId})"><path d="${shapeD}" ${bgFillAttr}${fillRule}/>${innerSvg}</g>`,
    );
    refinableShapes.push({ clipId, mask: compMask, x0, y0, x1, y1, hasOwnClip: true });
    strategySet.add('Razor-Sharp Edge Clipping');
  }

  if (body.length === 0) return null;

  const defsBlock = defs.length > 0 ? `<defs>${defs.join('')}</defs>` : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${defsBlock}${body.join('')}</svg>`;
  return { svg, strategies: Array.from(strategySet), gradientCount, shapes: refinableShapes };
}
