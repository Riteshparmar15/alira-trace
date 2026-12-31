/**
 * Stage 4 — Client-Side SVG Optimizer & Semantic Cleanup.
 *
 * Ensures every downloaded SVG is compact, clean, editable in Figma/Illustrator,
 * and free of redundant transforms, empty paths, comments, or excessive decimals:
 *  - Strips XML declarations & generator comments
 *  - Rounds all path/polygon coordinates cleanly to 2 decimal places (supports `.33` leading dots!)
 *  - Strips empty / zero-area `<path>` elements
 *  - Strips redundant `transform="translate(0,0)"` attributes
 *  - Ensures crisp `viewBox="0 0 W H"` (normalized back to original image dimensions!)
 *  - Wraps vector content cleanly in semantic `<g id="alira-artwork">`
 *  - Accurately computes Path Count, Node Count, Gradient Count, Palette, and Output KB
 */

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
  } = {},
): SvgCleanupStats {
  const precision = Math.max(0, Math.min(4, options.precision ?? 2));
  const responsive = options.responsive ?? true;
  const removeMetadata = options.removeMetadata ?? true;
  const semanticLayers = options.semanticLayers ?? true;

  let out = rawSvg.trim();

  // 1. Strip XML declaration, comments, and editor metadata
  if (removeMetadata) {
    out = out
      .replace(/<\?xml[^>]*\?>\s*/gi, '')
      .replace(/<!--[\s\S]*?-->\s*/g, '')
      .replace(/<metadata\b[\s\S]*?<\/metadata>/gi, '');
  }

  // 2. Remove redundant zero-offset transforms
  out = out.replace(/\s+transform="translate\(\s*0(?:\.0+)?\s*,\s*0(?:\.0+)?\s*\)"/gi, '');

  // 3. Remove empty / zero-length paths
  out = out.replace(/<path\b[^>]*\bd="\s*(?:[Mm][\d.,\s+-]+[Zz]?\s*)?"[^>]*\/?>/gi, (match) => {
    // Only drop if it literally has no drawing commands beyond M/Z
    const dm = match.match(/\bd="([^"]*)"/);
    if (!dm) return '';
    const d = dm[1].trim();
    if (!d) return '';
    if (/[LlHhVvCcSsQqTtAa]/.test(d)) return match;
    return '';
  });

  // 4. Round long floating-point decimals inside path `d` and polygon `points`
  out = out.replace(/(\bd=")([^"]+)(")/g, (_m, pre, val, post) => `${pre}${roundDecimals(val, precision)}${post}`);
  out = out.replace(/(\bpoints=")([^"]+)(")/g, (_m, pre, val, post) => `${pre}${roundDecimals(val, precision)}${post}`);

  // 5. Ensure clean SVG root with explicit viewBox and responsive dimensions
  out = out.replace(/<svg\b[^>]*>/i, (tag) => {
    let next = tag;
    if (!/xmlns=/i.test(next)) {
      next = next.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
    }
    if (/viewBox=/i.test(next)) {
      next = next.replace(/viewBox="[^"]*"/i, `viewBox="0 0 ${origWidth} ${origHeight}"`);
    } else {
      next = next.replace(/>$/, ` viewBox="0 0 ${origWidth} ${origHeight}">`);
    }
    if (responsive) {
      next = next.replace(/\s+width="[^"]*"/gi, '').replace(/\s+height="[^"]*"/gi, '');
    } else {
      if (/\bwidth=/i.test(next)) next = next.replace(/\bwidth="[^"]*"/i, `width="${origWidth}"`);
      else next = next.replace(/>$/, ` width="${origWidth}">`);
      if (/\bheight=/i.test(next)) next = next.replace(/\bheight="[^"]*"/i, `height="${origHeight}"`);
      else next = next.replace(/>$/, ` height="${origHeight}">`);
    }
    return next;
  });

  // 6. Optional semantic `<g id="alira-artwork">` layer wrapper (keeps `<defs>` outside!)
  if (semanticLayers && !out.includes('id="alira-artwork"')) {
    const defsMatch = out.match(/<defs\b[\s\S]*?<\/defs>/i);
    if (defsMatch) {
      const defs = defsMatch[0];
      const openEnd = out.indexOf('>') + 1;
      const closeStart = out.lastIndexOf('</svg>');
      if (openEnd > 0 && closeStart > openEnd) {
        const rootOpen = out.slice(0, openEnd);
        const inner = out.slice(openEnd, closeStart).replace(defs, '').trim();
        out = `${rootOpen}${defs}<g id="alira-artwork">${inner}</g></svg>`;
      }
    } else {
      const openEnd = out.indexOf('>') + 1;
      const closeStart = out.lastIndexOf('</svg>');
      if (openEnd > 0 && closeStart > openEnd) {
        const rootOpen = out.slice(0, openEnd);
        const inner = out.slice(openEnd, closeStart).trim();
        out = `${rootOpen}<g id="alira-artwork">${inner}</g></svg>`;
      }
    }
  }

  // 7. Minify or format whitespace
  if (options.minify) {
    out = out.replace(/>\s+</g, '><').replace(/\s{2,}/g, ' ').trim();
  } else if (options.prettyPrint) {
    out = out.replace(/></g, '>\n<');
  }

  // 8. Compute genuine element & geometry statistics
  const pathMatches = out.match(/<path\b[^>]*>/gi) ?? [];
  const circleMatches = out.match(/<circle\b[^>]*>/gi) ?? [];
  const polyMatches = out.match(/<polygon\b[^>]*>/gi) ?? [];
  const gradMatches = out.match(/<(?:linearGradient|radialGradient)\b/gi) ?? [];

  let nodeCount = circleMatches.length * 4;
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
  const hexMatches = out.match(/#(?:[0-9a-fA-F]{6})\b/g) ?? [];
  for (const hx of hexMatches) paletteSet.add(hx.toUpperCase());

  const hasRaster = /<image\b|data:image\/[a-zA-Z0-9.+-]+;base64,/i.test(out);
  const primitiveCount = pathMatches.length + circleMatches.length + polyMatches.length;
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
