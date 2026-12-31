export interface VTracerOptions {
  preset?: 'bw' | 'poster' | 'photo';
  clustering?: 'color-cluster' | 'bw' | 'watershed';
  hierarchical?: 'stacked' | 'cutout';
  mode?: 'pixel' | 'polygon' | 'spline' | 'lineart';
  filterSpeckle?: number;
  colorPrecision?: number;
  layerDifference?: number;
  cornerThreshold?: number;
  lengthThreshold?: number;
  maxIterations?: number;
  spliceThreshold?: number;
  simplify?: number;
  pathPrecision?: number;
  palette?: string[];
  maxColors?: number;
  optimize?: number;
  binaryThreshold?: number;
  adaptive?: boolean;
  adaptiveWindow?: number;
  adaptiveT?: number;
  watershedDetail?: number;
}

export function initVTracer(wasmUrl: string): Promise<unknown>;
export function vectorize_bytes(data: Uint8Array, options?: VTracerOptions): string;
export function vectorize_rgba(data: Uint8Array, width: number, height: number, options?: VTracerOptions): string;
