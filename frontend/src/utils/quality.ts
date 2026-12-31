/**
 * Real browser-side pixel accuracy measurement.
 * Rasterizes the actual generated SVG through Chromium/WebKit/Gecko's native SVG engine
 * and compares every pixel (RGB + Alpha) against the untouched original image.
 * Zero fake or estimated scores.
 */

export interface MeasuredAccuracy {
  pixelMatchPct: number;
  colorAccuracyPct: number;
  alphaAccuracyPct: number;
  psnrDb: number;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

export async function measureSvgAccuracy(
  originalSrc: string,
  svgString: string,
  maxSide = 1024,
): Promise<MeasuredAccuracy | null> {
  if (!originalSrc || !svgString) return null;

  // Ensure the temporary SVG blob carries explicit aspect-matched dimensions for cross-browser canvas accuracy
  const vbMatch = svgString.match(/viewBox=["']\s*([-\d.]+)\s+([-\d.]+)\s+([\d.]+)\s+([\d.]+)\s*["']/i);
  const vbW = vbMatch ? parseFloat(vbMatch[3]) : 0;
  const vbH = vbMatch ? parseFloat(vbMatch[4]) : 0;

  let sizedSvg = svgString;
  if (vbW > 0 && vbH > 0 && !/<svg[^>]*\bwidth=/i.test(svgString.slice(0, 300))) {
    sizedSvg = svgString.replace(/<svg\b/i, `<svg width="${vbW}" height="${vbH}"`);
  }

  const svgBlob = new Blob([sizedSvg], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const [origImg, svgImg] = await Promise.all([loadImage(originalSrc), loadImage(svgUrl)]);

    const natW = origImg.naturalWidth || 256;
    const natH = origImg.naturalHeight || 256;
    const scale = Math.min(1, maxSide / Math.max(natW, natH));
    const w = Math.max(16, Math.round(natW * scale));
    const h = Math.max(16, Math.round(natH * scale));

    const cOrig = document.createElement('canvas');
    cOrig.width = w;
    cOrig.height = h;
    const ctxO = cOrig.getContext('2d', { willReadFrequently: true });

    const cSvg = document.createElement('canvas');
    cSvg.width = w;
    cSvg.height = h;
    const ctxS = cSvg.getContext('2d', { willReadFrequently: true });

    if (!ctxO || !ctxS) return null;

    ctxO.clearRect(0, 0, w, h);
    ctxO.drawImage(origImg, 0, 0, w, h);
    const dO = ctxO.getImageData(0, 0, w, h).data;

    ctxS.clearRect(0, 0, w, h);
    ctxS.drawImage(svgImg, 0, 0, w, h);
    const dS = ctxS.getImageData(0, 0, w, h).data;

    const totalPixels = w * h;
    let sumAbsDiffPremul = 0;
    let sumSqDiffPremul = 0;
    let sumColorDist = 0;
    let visiblePixels = 0;
    let sumAlphaDiff = 0;

    for (let i = 0; i < dO.length; i += 4) {
      const aO = dO[i + 3] / 255;
      const aS = dS[i + 3] / 255;
      sumAlphaDiff += Math.abs(aO - aS);

      // Compare premultiplied RGBA so transparent pixels match fairly on ANY background
      const rO = dO[i] * aO;
      const gO = dO[i + 1] * aO;
      const bO = dO[i + 2] * aO;

      const rS = dS[i] * aS;
      const gS = dS[i + 1] * aS;
      const bS = dS[i + 2] * aS;

      const dr = rO - rS;
      const dg = gO - gS;
      const db = bO - bS;

      sumAbsDiffPremul += (Math.abs(dr) + Math.abs(dg) + Math.abs(db)) / 3;
      sumSqDiffPremul += (dr * dr + dg * dg + db * db) / 3;

      if (aO > 0.1 || aS > 0.1) {
        sumColorDist += Math.sqrt(dr * dr + dg * dg + db * db);
        visiblePixels++;
      }
    }

    const mae = sumAbsDiffPremul / totalPixels;
    const mse = sumSqDiffPremul / totalPixels;
    const maxColorDist = Math.sqrt(3 * 255 * 255);
    const colorAccuracy =
      visiblePixels > 0 ? Math.max(0, Math.min(100, (1 - sumColorDist / visiblePixels / maxColorDist) * 100)) : 100;
    const pixelMatch = Math.max(0, Math.min(100, (1 - mae / 255) * 100));
    const alphaAccuracy = Math.max(0, Math.min(100, (1 - sumAlphaDiff / totalPixels) * 100));
    const psnr = mse < 1e-6 ? 60 : Math.min(60, 20 * Math.log10(255 / Math.sqrt(mse)));

    return {
      pixelMatchPct: Number(pixelMatch.toFixed(1)),
      colorAccuracyPct: Number(colorAccuracy.toFixed(1)),
      alphaAccuracyPct: Number(alphaAccuracy.toFixed(1)),
      psnrDb: Number(psnr.toFixed(1)),
    };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}
