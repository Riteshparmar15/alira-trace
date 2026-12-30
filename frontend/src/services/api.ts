import type { ConversionResponse, ConversionSettings, HealthInfo } from '../types';
import { vectorizeInBrowser } from './browserVectorizer';

const API_HOST = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, '') || '';
const API_BASE = `${API_HOST}/api/v1`;

function isStaticHost(): boolean {
  if (typeof window === 'undefined' || API_HOST) return false;
  const host = window.location.hostname;
  return host !== 'localhost' && host !== '127.0.0.1';
}

async function handleResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.detail) message = String(data.detail);
    } catch {
      // ignore json parse errors
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export async function fetchHealth(): Promise<HealthInfo> {
  const res = await fetch(`${API_BASE}/health`);
  return handleResponse<HealthInfo>(res);
}

export async function convertImage(
  params: { file?: File; imageId?: string; settings: ConversionSettings },
  signal?: AbortSignal,
): Promise<ConversionResponse> {
  // On static deployments (Vercel / GitHub Pages) with no external API configured,
  // run genuine VTracer 1.1.0 WebAssembly directly on-device with zero network errors!
  if (isStaticHost() && params.file) {
    return vectorizeInBrowser(params.file, params.settings);
  }

  const form = new FormData();
  if (params.imageId && !params.imageId.startsWith('local-')) {
    form.append('image_id', params.imageId);
  } else if (params.file) {
    form.append('file', params.file);
  } else {
    throw new Error('No image provided for conversion.');
  }
  form.append('settings_json', JSON.stringify(params.settings));

  try {
    const res = await fetch(`${API_BASE}/conversions`, {
      method: 'POST',
      body: form,
      signal,
    });
    if (res.status === 404 && params.file) {
      return vectorizeInBrowser(params.file, params.settings);
    }
    return await handleResponse<ConversionResponse>(res);
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    // Automatically fall back to private on-device WebAssembly engine if backend is offline
    if (params.file) {
      return vectorizeInBrowser(params.file, params.settings);
    }
    throw err;
  }
}

export async function downloadSvg(conversionId: string): Promise<Blob> {
  const res = await fetch(`${API_BASE}/conversions/${conversionId}/download?fmt=svg`);
  if (!res.ok) {
    throw new Error(`Failed to download SVG (${res.status})`);
  }
  return res.blob();
}

export async function purgeFiles(imageIds: string[], conversionIds: string[]): Promise<void> {
  const serverImageIds = imageIds.filter((id) => !id.startsWith('local-'));
  const serverConvIds = conversionIds.filter((id) => !id.startsWith('local-'));
  if (serverImageIds.length === 0 && serverConvIds.length === 0) return;
  const params = new URLSearchParams();
  serverImageIds.forEach((id) => params.append('image_ids', id));
  serverConvIds.forEach((id) => params.append('conversion_ids', id));
  const res = await fetch(`${API_BASE}/files/purge?${params.toString()}`, {
    method: 'DELETE',
  });
  await handleResponse(res);
}
