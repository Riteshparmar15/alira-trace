import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  PanelLeft,
  PanelRight,
  Redo2,
  RefreshCw,
  RotateCcw,
  Sliders,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { LeftSidebar } from '../components/converter/LeftSidebar';
import { PreviewCanvas } from '../components/converter/PreviewCanvas';
import { RightSidebar } from '../components/converter/RightSidebar';
import { UploadDropzone } from '../components/converter/UploadDropzone';
import { convertImage } from '../services/api';
import { useConverterStore } from '../store/useConverterStore';
import { cn, formatBytes, triggerDownload } from '../utils/format';
import { measureSvgAccuracy } from '../utils/quality';

export function ConverterPage() {
  const sourceFile = useConverterStore((s) => s.sourceFile);
  const sourcePreviewUrl = useConverterStore((s) => s.sourcePreviewUrl);
  const imageId = useConverterStore((s) => s.imageId);
  const sourceFilename = useConverterStore((s) => s.sourceFilename);
  const settings = useConverterStore((s) => s.settings);
  const result = useConverterStore((s) => s.result);
  const measuredAccuracy = useConverterStore((s) => s.measuredAccuracy);
  const isConverting = useConverterStore((s) => s.isConverting);
  const error = useConverterStore((s) => s.error);
  const historyIndex = useConverterStore((s) => s.historyIndex);
  const historyLength = useConverterStore((s) => s.history.length);
  const outlineMode = useConverterStore((s) => s.outlineMode);

  const setSourceFile = useConverterStore((s) => s.setSourceFile);
  const setResult = useConverterStore((s) => s.setResult);
  const setMeasuredAccuracy = useConverterStore((s) => s.setMeasuredAccuracy);
  const setIsConverting = useConverterStore((s) => s.setIsConverting);
  const setError = useConverterStore((s) => s.setError);
  const setOutlineMode = useConverterStore((s) => s.setOutlineMode);
  const undo = useConverterStore((s) => s.undo);
  const redo = useConverterStore((s) => s.redo);
  const resetSettings = useConverterStore((s) => s.resetSettings);

  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [mobilePanel, setMobilePanel] = useState<'none' | 'left' | 'right'>('none');
  const [copiedSvg, setCopiedSvg] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const lastSerializedSettings = useRef<string>('');

  const runConversion = useCallback(
    async (opts?: { forceFile?: boolean }) => {
      if (!sourceFile && !imageId) return;
      if (abortRef.current) abortRef.current.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;

      setIsConverting(true);
      setError(null);
      try {
        const useFile = opts?.forceFile || !imageId || imageId.startsWith('local-');
        const res = await convertImage(
          useFile && sourceFile
            ? { file: sourceFile, settings }
            : { file: sourceFile ?? undefined, imageId: imageId ?? undefined, settings },
          ctrl.signal,
        );
        if (!ctrl.signal.aborted) {
          setResult(res);
        }
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setError((err as Error).message || 'Conversion failed.');
      } finally {
        if (!ctrl.signal.aborted) {
          setIsConverting(false);
        }
      }
    },
    [sourceFile, imageId, settings, setIsConverting, setError, setResult],
  );

  // Initial conversion when a new image is loaded
  useEffect(() => {
    if (!sourceFile) return;
    lastSerializedSettings.current = JSON.stringify(settings);
    void runConversion({ forceFile: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceFile]);

  // Debounced live reconversion when controls change
  useEffect(() => {
    if (!sourceFile || !imageId) return;
    const serialized = JSON.stringify(settings);
    if (serialized === lastSerializedSettings.current) return;
    lastSerializedSettings.current = serialized;

    const timer = setTimeout(() => {
      void runConversion();
    }, 340);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings]);

  // Compute REAL browser-side pixel accuracy whenever SVG updates
  useEffect(() => {
    if (!result?.svg || !sourcePreviewUrl) {
      setMeasuredAccuracy(null);
      return;
    }
    let cancelled = false;
    void measureSvgAccuracy(sourcePreviewUrl, result.svg).then((acc) => {
      if (!cancelled) setMeasuredAccuracy(acc);
    });
    return () => {
      cancelled = true;
    };
  }, [result?.svg, sourcePreviewUrl, setMeasuredAccuracy]);

  // Keyboard shortcuts for studio workflow
  useEffect(() => {
    if (!sourceFile) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
        e.preventDefault();
        redo();
      } else if (e.key.toLowerCase() === 'o' && !e.ctrlKey && !e.metaKey) {
        setOutlineMode(!outlineMode);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sourceFile, undo, redo, outlineMode, setOutlineMode]);

  const handleDownloadSvg = () => {
    if (!result) return;
    const base = result.filename.replace(/\.[^/.]+$/, '') || 'alira-trace';
    triggerDownload(result.svg, `${base}.svg`, 'image/svg+xml');
  };

  const handleCopySvg = () => {
    if (!result?.svg) return;
    void navigator.clipboard.writeText(result.svg).then(() => {
      setCopiedSvg(true);
      setTimeout(() => setCopiedSvg(false), 1800);
    });
  };

  if (!sourceFile) {
    return (
      <div className="mx-auto flex min-h-[calc(100vh-3.5rem)] max-w-3xl flex-col items-center justify-center px-4 py-14">
        <span className="mb-3 inline-flex items-center rounded-full border border-[#635BFF]/25 bg-[#635BFF]/[0.08] px-3 py-1 text-xs font-semibold text-[#635BFF]">
          ALIRA TRACE Studio
        </span>
        <h1 className="text-center font-heading text-3xl font-bold tracking-tight text-[#18181B] dark:text-white sm:text-4xl">
          Convert any image to SVG
        </h1>
        <p className="mt-2 max-w-lg text-center text-sm text-[#71717A] dark:text-[#A1A1AA]">
          All-in-one precision vectorization automatically preserves gradients, exact circles, transparency, and smooth cubic Bézier curves.
        </p>
        <div className="mt-8 w-full">
          <UploadDropzone onFileSelected={setSourceFile} />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100vh-3.5rem)] flex-col overflow-hidden bg-[#FAFAFA] dark:bg-[#09090B]">
      {/* Workspace File Bar */}
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-[#E4E4E7] bg-[#FAFAFA] px-3 dark:border-[#27272A] dark:bg-[#09090B]">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setLeftOpen(!leftOpen)}
            title="Toggle controls sidebar"
            className="hidden rounded p-1 text-[#71717A] hover:bg-[#E4E4E7]/60 hover:text-[#18181B] dark:hover:bg-[#27272A] dark:hover:text-white lg:inline-flex"
          >
            <PanelLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setMobilePanel('left')}
            title="Open controls"
            className="inline-flex items-center gap-1 rounded-md border border-[#E4E4E7] bg-white px-2 py-1 text-[11px] font-medium text-[#18181B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-white lg:hidden"
          >
            <Sliders className="h-3 w-3 text-[#635BFF]" />
            Controls
          </button>
          <span className="truncate font-mono text-xs font-medium text-[#18181B] dark:text-[#E4E4E7]">
            {sourceFilename}
          </span>
          {result && (
            <span className="hidden rounded bg-[#E4E4E7]/70 px-1.5 py-0.5 font-mono text-[10px] text-[#52525B] dark:bg-[#27272A] dark:text-[#A1A1AA] sm:inline">
              {result.stats.width}×{result.stats.height}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,.psd,.tga,.ppm,.pgm,.pbm,.jfif"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) setSourceFile(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#E4E4E7] bg-white px-2.5 py-1 text-[11px] font-medium text-[#18181B] hover:border-[#635BFF]/50 dark:border-[#27272A] dark:bg-[#18181B] dark:text-white"
          >
            <Upload className="h-3 w-3" />
            <span className="hidden sm:inline">New Image</span>
          </button>
          <button
            type="button"
            onClick={() => setMobilePanel('right')}
            title="Open inspector"
            className="inline-flex items-center gap-1 rounded-md border border-[#E4E4E7] bg-white px-2 py-1 text-[11px] font-medium text-[#18181B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-white lg:hidden"
          >
            Inspector
          </button>
          <button
            type="button"
            onClick={() => setRightOpen(!rightOpen)}
            title="Toggle inspector sidebar"
            className="hidden rounded p-1 text-[#71717A] hover:bg-[#E4E4E7]/60 hover:text-[#18181B] dark:hover:bg-[#27272A] dark:hover:text-white lg:inline-flex"
          >
            <PanelRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div className="flex items-center gap-2 border-b border-[#EF4444]/30 bg-[#EF4444]/10 px-4 py-2 text-xs font-medium text-[#B91C1C] dark:text-[#FCA5A5]">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Main 3-Pane Studio */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {leftOpen && (
          <div className="hidden lg:flex">
            <LeftSidebar />
          </div>
        )}

        <PreviewCanvas />

        {rightOpen && (
          <div className="hidden lg:flex">
            <RightSidebar />
          </div>
        )}

        {/* Mobile Drawer Overlays */}
        {mobilePanel !== 'none' && (
          <div
            className="fixed inset-0 z-50 flex bg-black/50 backdrop-blur-sm lg:hidden"
            onClick={() => setMobilePanel('none')}
          >
            <div
              className={cn(
                'relative flex h-full w-[300px] max-w-[88vw] flex-col bg-white shadow-2xl dark:bg-[#111113]',
                mobilePanel === 'right' && 'ml-auto',
              )}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setMobilePanel('none')}
                className="absolute top-2.5 right-2.5 z-10 rounded-md p-1 text-[#71717A] hover:bg-[#F4F4F5] dark:hover:bg-[#27272A]"
                aria-label="Close panel"
              >
                <X className="h-4 w-4" />
              </button>
              {mobilePanel === 'left' ? <LeftSidebar /> : <RightSidebar />}
            </div>
          </div>
        )}
      </div>

      {/* Single Clean Bottom Action Toolbar */}
      <footer className="flex h-12 shrink-0 items-center justify-between gap-2 border-t border-[#E4E4E7] bg-white px-4 dark:border-[#27272A] dark:bg-[#111113]">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={historyIndex <= 0}
            onClick={undo}
            title="Undo (Ctrl+Z)"
            className="inline-flex items-center gap-1 rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-2.5 py-1.5 text-xs font-medium text-[#18181B] disabled:opacity-40 dark:border-[#27272A] dark:bg-[#18181B] dark:text-white"
          >
            <Undo2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Undo</span>
          </button>
          <button
            type="button"
            disabled={historyIndex >= historyLength - 1}
            onClick={redo}
            title="Redo (Ctrl+Y)"
            className="inline-flex items-center gap-1 rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-2.5 py-1.5 text-xs font-medium text-[#18181B] disabled:opacity-40 dark:border-[#27272A] dark:bg-[#18181B] dark:text-white"
          >
            <Redo2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Redo</span>
          </button>
          <button
            type="button"
            onClick={resetSettings}
            title="Reset all controls to defaults"
            className="inline-flex items-center gap-1 rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-2.5 py-1.5 text-xs font-medium text-[#52525B] hover:text-[#18181B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA] dark:hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Reset</span>
          </button>
        </div>

        {/* Live Telemetry Bar */}
        {result && !isConverting && (
          <div className="hidden items-center gap-2 font-mono text-[11px] text-[#71717A] md:flex">
            {measuredAccuracy && (
              <span className="rounded-full bg-[#16A34A]/10 px-2 py-0.5 font-semibold text-[#15803D] dark:text-[#4ADE80]">
                {measuredAccuracy.pixelMatchPct.toFixed(1)}% match
              </span>
            )}
            <span className="hidden rounded bg-[#F4F4F5] px-1.5 py-0.5 text-[10px] text-[#52525B] dark:bg-[#18181B] dark:text-[#A1A1AA] xl:inline">
              {result.engine_used}
            </span>
            <span>{result.stats.path_count} paths</span>
            <span>·</span>
            <span>{formatBytes(result.stats.svg_size_bytes)}</span>
            {result.validation.gradient_count > 0 && (
              <>
                <span>·</span>
                <span>{result.validation.gradient_count} grad</span>
              </>
            )}
          </div>
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isConverting}
            onClick={() => void runConversion()}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 text-xs font-medium text-[#18181B] hover:border-[#635BFF]/50 dark:border-[#27272A] dark:bg-[#18181B] dark:text-white',
              isConverting && 'opacity-60',
            )}
          >
            <RefreshCw className={cn('h-3.5 w-3.5', isConverting && 'animate-spin')} />
            <span className="hidden sm:inline">{isConverting ? 'Tracing…' : 'Reconvert'}</span>
          </button>
          <button
            type="button"
            disabled={!result}
            onClick={handleCopySvg}
            title="Copy clean SVG markup to clipboard"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 text-xs font-medium text-[#18181B] hover:border-[#635BFF]/50 disabled:opacity-50 dark:border-[#27272A] dark:bg-[#18181B] dark:text-white"
          >
            {copiedSvg ? <Check className="h-3.5 w-3.5 text-[#16A34A]" /> : <Copy className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{copiedSvg ? 'Copied!' : 'Copy SVG'}</span>
          </button>
          <button
            type="button"
            disabled={!result}
            onClick={handleDownloadSvg}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#635BFF] px-4 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#5249F5] disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            Download SVG
          </button>
        </div>
      </footer>
    </div>
  );
}
