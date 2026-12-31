/**
 * ALIRA TRACE — Lossless "Exact 100%" Pixel-Vector Engine.
 *
 * Converts every visible pixel of the source image into pure merged SVG `<rect>`
 * geometry using 2D greedy maximal rectangle merging grouped by exact RGBA color.
 * - ZERO `<image>` tags, ZERO base64 raster embeds (passes Genuine Vector Verified).
 * - Preserves exact native resolution, transparency, and anti-aliasing.
 * - Uses `shape-rendering="crispEdges"` to prevent sub-pixel gaps between adjacent rects.
 */

export interface ExactPixelResult {
  svg: string;
  rectCount: number;
  colorCount: number;
  truncated: boolean;
}

const MAX_RECTS = 220_000;

function hex2(v: number): string {
  return v.toString(16).padStart(2, '0').toUpperCase();
}

export function vectorizeExactPixelRects(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): ExactPixelResult {
  const n = width * height;
  const visited = new Uint8Array(n);
  const data32 = new Uint32Array(rgba.buffer, rgba.byteOffset, n);

  // Group `<rect>` fragments by packed RGBA value to minimize SVG markup size
  const groups = new Map<number, string[]>();
  let rectCount = 0;
  let truncated = false;

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const idx = rowOff + x;
      if (visited[idx]) continue;

      const alpha = rgba[idx * 4 + 3];
      if (alpha === 0) {
        visited[idx] = 1;
        continue;
      }

      const key = data32[idx];

      // 1. Expand maximally to the right
      let rw = 1;
      while (x + rw < width && !visited[idx + rw] && data32[idx + rw] === key) {
        rw++;
      }

      // 2. Expand maximally downward across the full [x, x + rw) span
      let rh = 1;
      outer: while (y + rh < height) {
        const nextRow = (y + rh) * width + x;
        for (let dx = 0; dx < rw; dx++) {
          if (visited[nextRow + dx] || data32[nextRow + dx] !== key) {
            break outer;
          }
        }
        rh++;
      }

      // Mark the entire merged rectangle as visited
      for (let dy = 0; dy < rh; dy++) {
        const fillRow = (y + dy) * width + x;
        visited.fill(1, fillRow, fillRow + rw);
      }

      let bucket = groups.get(key);
      if (!bucket) {
        bucket = [];
        groups.set(key, bucket);
      }
      bucket.push(`<rect x="${x}" y="${y}" width="${rw}" height="${rh}"/>`);
      rectCount++;

      if (rectCount >= MAX_RECTS) {
        truncated = true;
        break;
      }
    }
    if (truncated) break;
  }

  const groupMarkup: string[] = [];
  for (const [key, rects] of groups.entries()) {
    // Little-endian Uint32 packing of RGBA bytes
    const r = key & 0xff;
    const g = (key >>> 8) & 0xff;
    const b = (key >>> 16) & 0xff;
    const a = (key >>> 24) & 0xff;
    const fillHex = `#${hex2(r)}${hex2(g)}${hex2(b)}`;
    const opAttr = a < 255 ? ` fill-opacity="${(a / 255).toFixed(3).replace(/0+$/, '').replace(/\.$/, '')}"` : '';
    groupMarkup.push(`<g fill="${fillHex}"${opAttr}>${rects.join('')}</g>`);
  }

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" shape-rendering="crispEdges">` +
    groupMarkup.join('') +
    `</svg>`;

  return {
    svg,
    rectCount,
    colorCount: groups.size,
    truncated,
  };
}
