import React, { useRef, useState } from 'react';
import {
  Columns2,
  Eye,
  Grid,
  Maximize2,
  Minimize2,
  MoveHorizontal,
  PenTool,
  Search,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useConverterStore } from '../../store/useConverterStore';
import type { CanvasBackground, PreviewMode } from '../../types';
import { cn, formatBytes } from '../../utils/format';

export function PreviewCanvas() {
  const sourcePreviewUrl = useConverterStore((s) => s.sourcePreviewUrl);
  const result = useConverterStore((s) => s.result);
  const isConverting = useConverterStore((s) => s.isConverting);
  const previewMode = useConverterStore((s) => s.previewMode);
  const setPreviewMode = useConverterStore((s) => s.setPreviewMode);
  const canvasBackground = useConverterStore((s) => s.canvasBackground);
  const setCanvasBackground = useConverterStore((s) => s.setCanvasBackground);
  const customBgColor = useConverterStore((s) => s.customBgColor);
  const setCustomBgColor = useConverterStore((s) => s.setCustomBgColor);
  const outlineMode = useConverterStore((s) => s.outlineMode);
  const setOutlineMode = useConverterStore((s) => s.setOutlineMode);
  const zoom = useConverterStore((s) => s.zoom);
  const setZoom = useConverterStore((s) => s.setZoom);
  const sliderPosition = useConverterStore((s) => s.sliderPosition);
  const setSliderPosition = useConverterStore((s) => s.setSliderPosition);

  const stageRef = useRef<HTMLDivElement>(null);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panStart = useRef({ x: 0, y: 0, ox: 0, oy: 0 });
  const [isDraggingSlider, setIsDraggingSlider] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [loupeEnabled, setLoupeEnabled] = useState(false);
  const [loupePos, setLoupePos] = useState<{ x: number; y: number; rx: number; ry: number } | null>(null);

  const bgClass =
    canvasBackground === 'checkerboard'
      ? 'checkerboard'
      : canvasBackground === 'white'
      ? 'bg-white'
      : canvasBackground === 'black'
      ? 'bg-[#09090B]'
      : '';

  const bgStyle =
    canvasBackground === 'custom' ? { backgroundColor: customBgColor } : undefined;

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 0.87;
    setZoom(Number((zoom * factor).toFixed(2)));
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (isDraggingSlider) return;
    if ((e.target as HTMLElement).closest('[data-slider-handle]')) return;
    setIsPanning(true);
    panStart.current = { x: e.clientX, y: e.clientY, ox: pan.x, oy: pan.y };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (isDraggingSlider && stageRef.current) {
      const rect = stageRef.current.getBoundingClientRect();
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      setSliderPosition(Math.max(0, Math.min(100, pct)));
      return;
    }
    if (isPanning) {
      setPan({
        x: panStart.current.ox + (e.clientX - panStart.current.x),
        y: panStart.current.oy + (e.clientY - panStart.current.y),
      });
    }
  };

  const handlePointerUp = () => {
    setIsPanning(false);
    setIsDraggingSlider(false);
  };

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const aspectW = result?.stats.width ?? 512;
  const aspectH = result?.stats.height ?? 512;
  const maxBox = 480;
  const scaleToFit = Math.min(maxBox / Math.max(1, aspectW), maxBox / Math.max(1, aspectH));
  const boxW = Math.max(140, Math.round(aspectW * scaleToFit));
  const boxH = Math.max(140, Math.round(aspectH * scaleToFit));

  const previewModes: { id: PreviewMode; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'slider', label: 'Slider', icon: MoveHorizontal },
    { id: 'split', label: 'Split', icon: Columns2 },
    { id: 'vector', label: 'Vector', icon: PenTool },
    { id: 'original', label: 'Original', icon: Eye },
  ];

  const backgrounds: { id: CanvasBackground; label: string }[] = [
    { id: 'checkerboard', label: 'Transparent' },
    { id: 'white', label: 'White' },
    { id: 'black', label: 'Black' },
  ];

  return (
    <div
      className={cn(
        'flex flex-1 flex-col overflow-hidden bg-[#F4F4F5] dark:bg-[#0D0D10]',
        isFullscreen && 'fixed inset-0 z-50',
      )}
    >
      {/* Top Canvas Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E4E7] bg-white px-3 py-2 dark:border-[#27272A] dark:bg-[#111113]">
        {/* View Mode Tabs */}
        <div className="inline-flex items-center rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] p-0.5 dark:border-[#27272A] dark:bg-[#18181B]">
          {previewModes.map((m) => {
            const Icon = m.icon;
            const active = previewMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setPreviewMode(m.id)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                  active
                    ? 'bg-white text-[#18181B] shadow-subtle dark:bg-[#27272A] dark:text-white'
                    : 'text-[#71717A] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-white',
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{m.label}</span>
              </button>
            );
          })}
        </div>

        {/* Center Options: Outline, 400% Edge Loupe & Background */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              const next = !loupeEnabled;
              setLoupeEnabled(next);
              if (next && previewMode === 'split') setPreviewMode('slider');
            }}
            title="Toggle 400% Edge Inspector loupe (Original vs SVG)"
            className={cn(
              'inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors',
              loupeEnabled
                ? 'border-[#635BFF] bg-[#635BFF] text-white shadow-sm'
                : 'border-[#E4E4E7] bg-white text-[#52525B] hover:border-[#D4D4D8] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA]',
            )}
          >
            <Search className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">400% Loupe</span>
          </button>

          <button
            type="button"
            onClick={() => setOutlineMode(!outlineMode)}
            title="Toggle SVG wireframe / outline mode (O)"
            className={cn(
              'inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors',
              outlineMode
                ? 'border-[#635BFF] bg-[#635BFF]/10 text-[#635BFF]'
                : 'border-[#E4E4E7] bg-white text-[#52525B] hover:border-[#D4D4D8] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA]',
            )}
          >
            <Grid className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Outline</span>
          </button>

          {result && (
            <span className="hidden rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-2 py-1 font-mono text-[10px] font-medium text-[#52525B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA] xl:inline">
              {result.stats.path_count} paths · {formatBytes(result.stats.svg_size_bytes)}
            </span>
          )}

          <div className="flex items-center gap-1 rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-1.5 py-1 dark:border-[#27272A] dark:bg-[#18181B]">
            {backgrounds.map((b) => (
              <button
                key={b.id}
                type="button"
                title={`${b.label} canvas background`}
                onClick={() => setCanvasBackground(b.id)}
                className={cn(
                  'h-4 w-4 rounded border transition-transform',
                  b.id === 'checkerboard' && 'checkerboard',
                  b.id === 'white' && 'bg-white',
                  b.id === 'black' && 'bg-[#09090B]',
                  canvasBackground === b.id
                    ? 'scale-110 border-[#635BFF] ring-1 ring-[#635BFF]'
                    : 'border-[#D4D4D8] dark:border-[#3F3F46]',
                )}
              />
            ))}
            <input
              type="color"
              value={customBgColor}
              title="Custom canvas background colour"
              onChange={(e) => {
                setCustomBgColor(e.target.value);
                setCanvasBackground('custom');
              }}
              className="h-4 w-4 cursor-pointer rounded border-0 bg-transparent p-0"
            />
          </div>
        </div>

        {/* Zoom Controls */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setZoom(Number((zoom / 1.25).toFixed(2)))}
            title="Zoom out"
            className="rounded-md p-1 text-[#52525B] hover:bg-[#F4F4F5] dark:text-[#A1A1AA] dark:hover:bg-[#27272A]"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={resetView}
            title="Reset zoom & pan (Fit)"
            className="min-w-[52px] rounded-md px-1.5 py-0.5 text-center font-mono text-[11px] font-medium text-[#18181B] hover:bg-[#F4F4F5] dark:text-white dark:hover:bg-[#27272A]"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom(Number((zoom * 1.25).toFixed(2)))}
            title="Zoom in (up to 3200%)"
            className="rounded-md p-1 text-[#52525B] hover:bg-[#F4F4F5] dark:text-[#A1A1AA] dark:hover:bg-[#27272A]"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setIsFullscreen(!isFullscreen)}
            title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen preview'}
            className="ml-1 rounded-md p-1 text-[#52525B] hover:bg-[#F4F4F5] dark:text-[#A1A1AA] dark:hover:bg-[#27272A]"
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Main Interactive Canvas */}
      <div
        className={cn(
          'relative flex flex-1 items-center justify-center overflow-hidden p-6 select-none',
          isPanning ? 'cursor-grabbing' : 'cursor-grab',
        )}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
      >
        {/* Loading Overlay */}
        {isConverting && (
          <div className="absolute top-4 left-1/2 z-30 -translate-x-1/2 inline-flex items-center gap-2 rounded-full border border-[#635BFF]/30 bg-white/95 px-4 py-1.5 text-xs font-medium text-[#18181B] shadow-elevated backdrop-blur dark:bg-[#18181B]/95 dark:text-white">
            <span className="h-2.5 w-2.5 animate-ping rounded-full bg-[#635BFF]" />
            Vectorizing with Bézier spline engine…
          </div>
        )}

        {previewMode === 'split' ? (
          <div className="grid w-full max-w-5xl grid-cols-1 gap-4 md:grid-cols-2">
            <div className="flex flex-col items-center">
              <span className="mb-2 rounded-full border border-[#E4E4E7] bg-white px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[#71717A] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA]">
                Original Raster
              </span>
              <div
                className={cn('relative overflow-hidden rounded-xl border border-[#E4E4E7] shadow-subtle dark:border-[#27272A]', bgClass)}
                style={{ ...bgStyle, width: Math.min(boxW, 420), height: Math.min(boxH, 420) }}
              >
                <div
                  className="h-full w-full"
                  style={{
                    transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                    transformOrigin: 'center center',
                  }}
                >
                  {sourcePreviewUrl && (
                    <img
                      src={sourcePreviewUrl}
                      alt="Original"
                      draggable={false}
                      className="h-full w-full object-contain"
                    />
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-col items-center">
              <span className="mb-2 rounded-full border border-[#635BFF]/30 bg-[#635BFF]/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[#635BFF]">
                Converted Vector SVG
              </span>
              <div
                className={cn('relative overflow-hidden rounded-xl border border-[#E4E4E7] shadow-subtle dark:border-[#27272A]', bgClass)}
                style={{ ...bgStyle, width: Math.min(boxW, 420), height: Math.min(boxH, 420) }}
              >
                <div
                  className={cn('svg-preview-container h-full w-full', outlineMode && 'svg-outline-mode')}
                  style={{
                    transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                    transformOrigin: 'center center',
                  }}
                  dangerouslySetInnerHTML={{ __html: result?.svg ?? '' }}
                />
              </div>
            </div>
          </div>
        ) : (
          <div
            ref={stageRef}
            onPointerMove={(e) => {
              if (!loupeEnabled || !stageRef.current) return;
              const rect = stageRef.current.getBoundingClientRect();
              const x = e.clientX - rect.left;
              const y = e.clientY - rect.top;
              setLoupePos({ x, y, rx: x / rect.width, ry: y / rect.height });
            }}
            onPointerLeave={() => setLoupePos(null)}
            className={cn(
              'relative overflow-hidden rounded-2xl border border-[#E4E4E7] shadow-elevated dark:border-[#27272A]',
              loupeEnabled && 'cursor-crosshair',
              bgClass,
            )}
            style={{ ...bgStyle, width: boxW, height: boxH }}
          >
            {/* Transform Wrapper */}
            <div
              className="relative h-full w-full"
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                transformOrigin: 'center center',
              }}
            >
              {/* Layer 1: Vector SVG */}
              {(previewMode === 'vector' || previewMode === 'slider') && result?.svg && (
                <div
                  className={cn('svg-preview-container absolute inset-0', outlineMode && 'svg-outline-mode')}
                  dangerouslySetInnerHTML={{ __html: result.svg }}
                />
              )}

              {/* Layer 2: Original Raster (full or clipped for slider) */}
              {(previewMode === 'original' || previewMode === 'slider') && sourcePreviewUrl && (
                <div
                  className="absolute inset-0 overflow-hidden"
                  style={
                    previewMode === 'slider'
                      ? { clipPath: `inset(0 ${100 - sliderPosition}% 0 0)` }
                      : undefined
                  }
                >
                  <img
                    src={sourcePreviewUrl}
                    alt="Original raster source"
                    draggable={false}
                    className="h-full w-full object-contain"
                  />
                </div>
              )}
            </div>

            {/* Interactive Slider Handle (outside scale transform so it stays crisp) */}
            {previewMode === 'slider' && result?.svg && (
              <>
                <div
                  data-slider-handle
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setIsDraggingSlider(true);
                  }}
                  className="absolute top-0 bottom-0 z-20 w-0.5 cursor-ew-resize bg-[#635BFF]"
                  style={{ left: `${sliderPosition}%` }}
                >
                  <div className="absolute top-1/2 left-1/2 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-[#635BFF] text-white shadow-lg">
                    <MoveHorizontal className="h-4 w-4" />
                  </div>
                </div>
                <span className="pointer-events-none absolute bottom-2.5 left-2.5 z-10 rounded bg-black/65 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white backdrop-blur">
                  Raster
                </span>
                <span className="pointer-events-none absolute bottom-2.5 right-2.5 z-10 rounded bg-[#635BFF]/90 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white backdrop-blur">
                  Vector SVG
                </span>
              </>
            )}

            {/* 400% Edge Inspector Split Loupe (Left: Original Raster | Right: Generated SVG) */}
            {loupeEnabled && loupePos && result?.svg && sourcePreviewUrl && (
              <div
                className={cn(
                  'pointer-events-none absolute z-30 h-[210px] w-[210px] overflow-hidden rounded-full border-2 border-[#635BFF] shadow-2xl',
                  bgClass,
                )}
                style={{
                  ...bgStyle,
                  left: loupePos.x - 105,
                  top: loupePos.y - 105,
                }}
              >
                {/* Left half: Original Raster at 400% */}
                <div className="absolute inset-0" style={{ clipPath: 'inset(0 50% 0 0)' }}>
                  <img
                    src={sourcePreviewUrl}
                    alt=""
                    draggable={false}
                    style={{
                      position: 'absolute',
                      width: boxW * 4,
                      height: boxH * 4,
                      maxWidth: 'none',
                      left: 105 - loupePos.rx * boxW * 4,
                      top: 105 - loupePos.ry * boxH * 4,
                      objectFit: 'contain',
                    }}
                  />
                </div>
                {/* Right half: Vector SVG at 400% */}
                <div className="absolute inset-0" style={{ clipPath: 'inset(0 0 0 50%)' }}>
                  <div
                    className={cn('svg-preview-container', outlineMode && 'svg-outline-mode')}
                    style={{
                      position: 'absolute',
                      width: boxW * 4,
                      height: boxH * 4,
                      left: 105 - loupePos.rx * boxW * 4,
                      top: 105 - loupePos.ry * boxH * 4,
                    }}
                    dangerouslySetInnerHTML={{ __html: result.svg }}
                  />
                </div>
                {/* Center divider + labels */}
                <div className="absolute top-0 bottom-0 left-1/2 w-[1.5px] -translate-x-1/2 bg-[#635BFF]" />
                <span className="absolute top-2.5 left-1/2 -translate-x-1/2 rounded-full bg-black/75 px-2 py-0.5 font-mono text-[9px] font-semibold text-white">
                  400%
                </span>
                <span className="absolute bottom-4 left-8 rounded bg-black/75 px-1.5 py-0.5 text-[8px] font-semibold uppercase text-white">
                  Raster
                </span>
                <span className="absolute bottom-4 right-8 rounded bg-[#635BFF]/95 px-1.5 py-0.5 text-[8px] font-semibold uppercase text-white">
                  SVG
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
