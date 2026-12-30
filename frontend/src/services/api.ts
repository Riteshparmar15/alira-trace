import type { ConversionResponse, ConversionSettings, HealthInfo } from '../types';

const API_HOST = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, '') || '';
const API_BASE = `${API_HOST}/api/v1`;

async function handleResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    if (res.status === 404 && !API_HOST && window.location.hostname.endsWith('github.io')) {
      throw new Error(
        'Backend API is not connected on this static GitHub Pages preview. Deploy backend/ (e.g., via render.yaml) and set VITE_API_BASE_URL in GitHub Actions variables.',
      );
    }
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
  const form = new FormData();
  if (params.file) {
    form.append('file', params.file);
  } else if (params.imageId) {
    form.append('image_id', params.imageId);
  } else {
    throw new Error('No image provided for conversion.');
  }
  form.append('settings_json', JSON.stringify(params.settings));

  const res = await fetch(`${API_BASE}/conversions`, {
    method: 'POST',
    body: form,
    signal,
  });
  return handleResponse<ConversionResponse>(res);
}

export async function downloadSvg(conversionId: string): Promise<Blob> {
  const res = await fetch(`${API_BASE}/conversions/${conversionId}/download?fmt=svg`);
  if (!res.ok) {
    throw new Error(`Failed to download SVG (${res.status})`);
  }
  return res.blob();
}

export async function purgeFiles(imageIds: string[], conversionIds: string[]): Promise<void> {
  const params = new URLSearchParams();
  imageIds.forEach((id) => params.append('image_ids', id));
  conversionIds.forEach((id) => params.append('conversion_ids', id));
  const res = await fetch(`${API_BASE}/files/purge?${params.toString()}`, {
    method: 'DELETE',
  });
  await handleResponse(res);
}
