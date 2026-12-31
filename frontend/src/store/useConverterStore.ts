import { create } from 'zustand';
import type {
  CanvasBackground,
  ConversionResponse,
  ConversionSettings,
  PreviewMode,
  ThemeMode,
} from '../types';
import type { MeasuredAccuracy } from '../utils/quality';

export const DEFAULT_SETTINGS: ConversionSettings = {
  mode: 'logo_precision',
  use_mode_preset: true,
  color_mode: 'original',
  hierarchical: 'stacked',
  reconstruct_gradients: true,
  snap_geometry: true,
  detail_level: 8,
  filter_speckle: 3,
  color_precision: 7,
  layer_difference: 8,
  corner_threshold: 60,
  length_threshold: 3.2,
  splice_threshold: 45,
  path_precision: 2,
  curve_mode: 'spline',
  simplify: 1.5,
  watershed_detail: 145,
  max_colors: 24,
  brightness: 0,
  contrast: 0,
  sharpness: 0,
  denoise: 0,
  remove_background: false,
  bg_tolerance: 28,
  invert_colors: false,
  threshold: 128,
  single_color: '#18181B',
  color_replacements: {},
  deleted_colors: [],
  responsive: true,
  optimize_svg: true,
  minify_svg: false,
  pretty_print: false,
  remove_metadata: true,
  group_by_color: false,
  output_width: null,
  output_height: null,
  frame_index: 0,
};

function loadInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem('alira-trace-theme') as ThemeMode | null;
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
  } catch {
    // ignore
  }
  return 'system';
}

interface ConverterState {
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;

  // Source image
  sourceFile: File | null;
  sourcePreviewUrl: string | null;
  sourceFilename: string;
  imageId: string | null;

  // Conversion history (undo/redo)
  history: ConversionSettings[];
  historyIndex: number;
  settings: ConversionSettings;

  // Result & real browser-measured accuracy
  result: ConversionResponse | null;
  measuredAccuracy: MeasuredAccuracy | null;
  isConverting: boolean;
  error: string | null;
  imageIdsCreated: string[];
  conversionIdsCreated: string[];

  // Workspace view state
  previewMode: PreviewMode;
  canvasBackground: CanvasBackground;
  customBgColor: string;
  outlineMode: boolean;
  zoom: number;
  sliderPosition: number;

  // Actions
  setSourceFile: (file: File) => void;
  clearWorkspace: () => void;
  updateSettings: (patch: Partial<ConversionSettings>, recordHistory?: boolean) => void;
  undo: () => void;
  redo: () => void;
  resetSettings: () => void;
  setResult: (res: ConversionResponse | null) => void;
  setMeasuredAccuracy: (acc: MeasuredAccuracy | null) => void;
  setIsConverting: (loading: boolean) => void;
  setError: (err: string | null) => void;
  setPreviewMode: (m: PreviewMode) => void;
  setCanvasBackground: (bg: CanvasBackground) => void;
  setCustomBgColor: (hex: string) => void;
  setOutlineMode: (on: boolean) => void;
  setZoom: (z: number) => void;
  setSliderPosition: (p: number) => void;
}

export const useConverterStore = create<ConverterState>((set, get) => ({
  theme: loadInitialTheme(),
  setTheme: (theme) => {
    try {
      localStorage.setItem('alira-trace-theme', theme);
    } catch {
      // ignore
    }
    set({ theme });
  },

  sourceFile: null,
  sourcePreviewUrl: null,
  sourceFilename: '',
  imageId: null,

  history: [DEFAULT_SETTINGS],
  historyIndex: 0,
  settings: DEFAULT_SETTINGS,

  result: null,
  measuredAccuracy: null,
  isConverting: false,
  error: null,
  imageIdsCreated: [],
  conversionIdsCreated: [],

  previewMode: 'split',
  canvasBackground: 'black',
  customBgColor: '#635BFF',
  outlineMode: false,
  zoom: 1,
  sliderPosition: 50,

  setSourceFile: (file) => {
    const prevUrl = get().sourcePreviewUrl;
    if (prevUrl) URL.revokeObjectURL(prevUrl);
    const url = URL.createObjectURL(file);
    set({
      sourceFile: file,
      sourcePreviewUrl: url,
      sourceFilename: file.name,
      imageId: null,
      result: null,
      measuredAccuracy: null,
      error: null,
      zoom: 1,
      sliderPosition: 50,
    });
  },

  clearWorkspace: () => {
    const prevUrl = get().sourcePreviewUrl;
    if (prevUrl) URL.revokeObjectURL(prevUrl);
    set({
      sourceFile: null,
      sourcePreviewUrl: null,
      sourceFilename: '',
      imageId: null,
      result: null,
      measuredAccuracy: null,
      error: null,
      isConverting: false,
      settings: DEFAULT_SETTINGS,
      history: [DEFAULT_SETTINGS],
      historyIndex: 0,
      imageIdsCreated: [],
      conversionIdsCreated: [],
      zoom: 1,
      sliderPosition: 50,
    });
  },

  updateSettings: (patch, recordHistory = true) => {
    const current = get().settings;
    // Keep mode='smart_auto' unified unless user explicitly tweaks granular raw tracing params
    const isGranularOverride =
      patch.filter_speckle !== undefined ||
      patch.color_precision !== undefined ||
      patch.layer_difference !== undefined ||
      patch.corner_threshold !== undefined ||
      patch.length_threshold !== undefined ||
      patch.curve_mode !== undefined;

    const next: ConversionSettings = {
      ...current,
      ...patch,
      mode: patch.mode ?? current.mode,
      use_mode_preset: isGranularOverride
        ? false
        : patch.use_mode_preset !== undefined
        ? patch.use_mode_preset
        : current.use_mode_preset,
    };

    if (!recordHistory) {
      set({ settings: next });
      return;
    }
    const sliced = get().history.slice(0, get().historyIndex + 1);
    const nextHistory = [...sliced, next].slice(-30);
    set({
      settings: next,
      history: nextHistory,
      historyIndex: nextHistory.length - 1,
    });
  },

  undo: () => {
    const idx = get().historyIndex;
    if (idx > 0) {
      const nextIdx = idx - 1;
      set({ historyIndex: nextIdx, settings: get().history[nextIdx] });
    }
  },

  redo: () => {
    const idx = get().historyIndex;
    const hist = get().history;
    if (idx < hist.length - 1) {
      const nextIdx = idx + 1;
      set({ historyIndex: nextIdx, settings: hist[nextIdx] });
    }
  },

  resetSettings: () => {
    set({
      settings: DEFAULT_SETTINGS,
      history: [DEFAULT_SETTINGS],
      historyIndex: 0,
    });
  },

  setResult: (res) => {
    if (!res) {
      set({ result: null, measuredAccuracy: null });
      return;
    }
    const imgs = new Set(get().imageIdsCreated);
    imgs.add(res.image_id);
    const convs = new Set(get().conversionIdsCreated);
    convs.add(res.id);
    set({
      result: res,
      imageId: res.image_id,
      imageIdsCreated: Array.from(imgs),
      conversionIdsCreated: Array.from(convs),
      error: null,
    });
  },

  setMeasuredAccuracy: (acc) => set({ measuredAccuracy: acc }),
  setIsConverting: (loading) => set({ isConverting: loading }),
  setError: (err) => set({ error: err }),
  setPreviewMode: (m) => set({ previewMode: m }),
  setCanvasBackground: (bg) => set({ canvasBackground: bg }),
  setCustomBgColor: (hex) => set({ customBgColor: hex }),
  setOutlineMode: (on) => set({ outlineMode: on }),
  setZoom: (z) => set({ zoom: Math.max(0.25, Math.min(32, z)) }),
  setSliderPosition: (p) => set({ sliderPosition: Math.max(0, Math.min(100, p)) }),
}));
