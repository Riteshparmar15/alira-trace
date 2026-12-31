/**
 * Stage 4 — Commercial SVGO Multipass Optimizer & Geometry Stats.
 *
 * Uses official `svgo/browser` (`multipass: true`) with safe overrides so
 * `<linearGradient>`, `<radialGradient>`, `<clipPath>`, and `viewBox` remain intact
 * while stripping redundant transforms, unused defs, metadata, and extra decimals.
 */

import { optimize as svgoOptimize } from 'svgo/browser';

const NUM_RE = /-?(?:\d+\.\d{3,}|\.\d{3,})/g;

export interface SvgCleanupStats {
  svg: string;
  pathCount: number;
  nodeCount: number;
  gradientCount: number;
  palette: string[];
  bytes: number;
  valid: boolean;
  hasRaster: boolean;
}

function roundDecimals(text: string, decimals: number): string {
  return text.replace(NUM_RE, (m) => {
    const n = parseFloat(m);
    if (!Number.isFinite(n)) return m;
    const s = n.toFixed(decimals);
    const trimmed = s.replace(/(\.\d*?[1-9])0+$|\.0+$/, '$1');
    return trimmed === '-0' ? '0' : trimmed;
  });
}

export function cleanupAndOptimizeSvg(
  rawSvg: string,
  origWidth: number,
  origHeight: number,
  options: {
    precision?: number;
    responsive?: boolean;
    removeMetadata?: boolean;
    minify?: boolean;
    prettyPrint?: boolean;
    semanticLayers?: boolean;
    skipSvgo?: boolean;
  } = {},
): SvgCleanupStats {
  const precision = Math.max(0, Math.min(4, options.precision ?? 2));
  const responsive = options.responsive ?? true;
  const removeMetadata = options.removeMetadata ?? true;

  let out = rawSvg.trim();

  // Ensure root SVG carries clean viewBox before SVGO runs
  out = out.replace(/<svg\b[^>]*>/i, (tag) => {
    let next = tag;
    if (!/xmlns=/i.test(next)) {
      next = next.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
    }
    if (!/viewBox=/i.test(next)) {
      next = next.replace(/>$/, ` viewBox="0 0 ${origWidth} ${origHeight}">`);
    }
    return next;
  });

  // Run official SVGO multipass optimization in the browser (skip for huge lossless RLE SVGs)
  const shouldRunSvgo = !options.skipSvgo && out.length <= 450_000;
  if (shouldRunSvgo) {
    try {
      const svgoRes = svgoOptimize(out, {
        multipass: true,
        js2svg: {
          pretty: Boolean(options.prettyPrint && !options.minify),
          indent: 2,
        },
        plugins: [
          {
            name: 'preset-default',
            params: {
              overrides: {
                removeViewBox: false,
                cleanupIds: false, // Preserve gradient, clipPath, and filter IDs reliably
                removeUselessDefs: false,
                cleanupNumericValues: { floatPrecision: precision },
                convertPathData: { floatPrecision: precision },
              },
            },
          },
          ...(responsive ? (['removeDimensions'] as const) : []),
        ],
      });
      if (svgoRes?.data && svgoRes.data.includes('<svg')) {
        out = svgoRes.data;
      }
    } catch {
      // Graceful fallback regex cleanup if SVGO encounters unusual markup
      if (removeMetadata) {
        out = out
          .replace(/<\?xml[^>]*\?>\s*/gi, '')
          .replace(/<!--[\s\S]*?-->\s*/g, '')
          .replace(/<metadata\b[\s\S]*?<\/metadata>/gi, '');
      }
      out = out.replace(/\s+transform="translate\(\s*0(?:\.0+)?\s*,\s*0(?:\.0+)?\s*\)"/gi, '');
      out = out.replace(/(\bd=")([^"]+)(")/g, (_m, pre, val, post) => `${pre}${roundDecimals(val, precision)}${post}`);
      out = out.replace(/(\bpoints=")([^"]+)(")/g, (_m, pre, val, post) => `${pre}${roundDecimals(val, precision)}${post}`);
      if (options.minify) {
        out = out.replace(/>\s+</g, '><').replace(/\s{2,}/g, ' ').trim();
      }
    }
  }

  // Ensure explicit non-responsive dimensions if user requested fixed size
  if (!responsive) {
    out = out.replace(/<svg\b[^>]*>/i, (tag) => {
      let next = tag;
      if (/\bwidth=/i.test(next)) next = next.replace(/\bwidth="[^"]*"/i, `width="${origWidth}"`);
      else next = next.replace(/>$/, ` width="${origWidth}">`);
      if (/\bheight=/i.test(next)) next = next.replace(/\bheight="[^"]*"/i, `height="${origHeight}"`);
      else next = next.replace(/>$/, ` height="${origHeight}">`);
      return next;
    });
  }

  // Compute genuine element & geometry statistics
  const pathMatches = out.match(/<path\b[^>]*>/gi) ?? [];
  const circleMatches = out.match(/<circle\b[^>]*>/gi) ?? [];
  const polyMatches = out.match(/<polygon\b[^>]*>/gi) ?? [];
  const rectMatches = out.match(/<rect\b[^>]*>/gi) ?? [];
  const gradMatches = out.match(/<(?:linearGradient|radialGradient)\b/gi) ?? [];

  let nodeCount = circleMatches.length * 4 + rectMatches.length * 4;
  const cmdRe = /[MmLlHhVvCcSsQqTtAa]/g;
  for (const pm of pathMatches) {
    const dm = pm.match(/\bd="([^"]*)"/);
    if (dm) {
      const cmds = dm[1].match(cmdRe);
      if (cmds) nodeCount += cmds.length;
    }
  }
  for (const pl of polyMatches) {
    const pts = pl.match(/\bpoints="([^"]*)"/);
    if (pts && pts[1].trim()) {
      nodeCount += pts[1].trim().split(/\s+/).length;
    }
  }

  const paletteSet = new Set<string>();
  const hexMatches = out.match(/#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g) ?? [];
  for (const hx of hexMatches) {
    const up = hx.toUpperCase();
    paletteSet.add(up.length === 4 ? `#${up[1]}${up[1]}${up[2]}${up[2]}${up[3]}${up[3]}` : up);
  }
  // SVG default fill is #000000 when SVGO strips explicit black fills
  const hasBlackDefaultPath =
    pathMatches.some((pm) => !/\bfill=/i.test(pm)) && !/<g\b[^>]*\bfill=/i.test(out);
  if (hasBlackDefaultPath || (pathMatches.length > 0 && paletteSet.size === 0)) {
    paletteSet.add('#000000');
  }

  const hasRaster = /<image\b|data:image\/[a-zA-Z0-9.+-]+;base64,/i.test(out);
  const primitiveCount = pathMatches.length + circleMatches.length + polyMatches.length + rectMatches.length;
  const valid = /<svg\b/i.test(out) && primitiveCount > 0 && !hasRaster;

  return {
    svg: out,
    pathCount: primitiveCount,
    nodeCount,
    gradientCount: gradMatches.length,
    palette: Array.from(paletteSet),
    bytes: new TextEncoder().encode(out).length,
    valid,
    hasRaster,
  };
}
