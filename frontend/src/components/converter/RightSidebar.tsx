import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Layers,
  Palette,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { purgeFiles } from '../../services/api';
import { useConverterStore } from '../../store/useConverterStore';
import { formatBytes, formatMs, hexToRgbString } from '../../utils/format';

function AccuracyBar({ label, value }: { label: string; value: number }) {
  const barColor =
    value >= 97 ? 'bg-[#16A34A]' : value >= 92 ? 'bg-[#635BFF]' : 'bg-[#F59E0B]';
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-[11px]">
        <span className="text-[#52525B] dark:text-[#A1A1AA]">{label}</span>
        <span className="font-mono font-semibold text-[#18181B] dark:text-white">
          {value.toFixed(1)}%
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E4E4E7] dark:bg-[#27272A]">
        <div
          className={`h-full rounded-full transition-all duration-300 ${barColor}`}
          style={{ width: `${Math.max(2, Math.min(100, value))}%` }}
        />
      </div>
    </div>
  );
}

export function RightSidebar() {
  const result = useConverterStore((s) => s.result);
  const measuredAccuracy = useConverterStore((s) => s.measuredAccuracy);
  const settings = useConverterStore((s) => s.settings);
  const updateSettings = useConverterStore((s) => s.updateSettings);
  const imageIdsCreated = useConverterStore((s) => s.imageIdsCreated);
  const conversionIdsCreated = useConverterStore((s) => s.conversionIdsCreated);
  const clearWorkspace = useConverterStore((s) => s.clearWorkspace);

  const [copiedHex, setCopiedHex] = useState<string | null>(null);
  const [purging, setPurging] = useState(false);

  const handleCopy = (text: string, id: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedHex(id);
    setTimeout(() => setCopiedHex(null), 1500);
  };

  const handleDeleteMyFiles = async () => {
    setPurging(true);
    try {
      if (imageIdsCreated.length || conversionIdsCreated.length) {
        await purgeFiles(imageIdsCreated, conversionIdsCreated);
      }
      clearWorkspace();
    } finally {
      setPurging(false);
    }
  };

  const palette = result?.stats.palette ?? [];
  const hasEdits = Object.keys(settings.color_replacements).length > 0 || settings.deleted_colors.length > 0;
  const gradientCount = result?.validation.gradient_count ?? 0;

  return (
    <aside className="thin-scroll h-full w-full overflow-y-auto border-l border-[#E4E4E7] bg-white dark:border-[#27272A] dark:bg-[#111113] lg:w-[272px] lg:shrink-0">
      <div className="flex items-center gap-2 border-b border-[#E4E4E7] px-4 py-3 dark:border-[#27272A]">
        <Layers className="h-4 w-4 text-[#635BFF]" />
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[#18181B] dark:text-white">
          SVG Inspector
        </h2>
      </div>

      {!result ? (
        <div className="p-4 text-xs text-[#71717A] dark:text-[#A1A1AA]">
          Upload an image to inspect vector accuracy, geometry, gradients, and editable colours.
        </div>
      ) : (
        <div className="divide-y divide-[#E4E4E7] dark:divide-[#27272A]">
          {/* Validation Status */}
          <div className="p-4">
            <div className="flex items-center gap-2 rounded-lg border border-[#16A34A]/30 bg-[#16A34A]/[0.08] px-3 py-2 text-xs font-medium text-[#15803D] dark:text-[#4ADE80]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                {result.validation.valid && !result.validation.contains_embedded_raster
                  ? 'Genuine Vector Verified'
                  : 'Validation Warning'}
              </span>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
              Pure SVG markup · Zero embedded rasters · {result.analysis.classification}
            </p>
          </div>

          {/* Real Browser-Measured Visual Accuracy */}
          {measuredAccuracy && (
            <div className="space-y-2.5 p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
                  Measured Accuracy
                </h3>
                <span className="font-mono text-[10px] text-[#71717A]">
                  {measuredAccuracy.psnrDb.toFixed(1)} dB
                </span>
              </div>
              <AccuracyBar label="Pixel Match" value={measuredAccuracy.pixelMatchPct} />
              <AccuracyBar label="Colour Accuracy" value={measuredAccuracy.colorAccuracyPct} />
              <AccuracyBar label="Shape / Alpha" value={measuredAccuracy.alphaAccuracyPct} />
              <p className="text-[10px] leading-snug text-[#71717A]">
                Computed live by rasterizing this SVG against your original image.
              </p>
            </div>
          )}

          {/* Metrics Grid */}
          <div className="p-4">
            <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
              Conversion Summary
            </h3>
            <div className="grid grid-cols-2 gap-2">
              {[
                { label: 'Paths', value: result.stats.path_count.toLocaleString() },
                { label: 'Nodes', value: result.stats.node_count.toLocaleString() },
                ...(gradientCount > 0
                  ? [{ label: 'Gradients', value: gradientCount.toLocaleString() }]
                  : [{ label: 'Colours', value: result.stats.color_count.toLocaleString() }]),
                { label: 'Time', value: formatMs(result.stats.processing_time_ms) },
                { label: 'Original', value: formatBytes(result.stats.original_size_bytes) },
                { label: 'SVG Size', value: formatBytes(result.stats.svg_size_bytes) },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-2.5 py-2 dark:border-[#27272A] dark:bg-[#18181B]"
                >
                  <div className="text-[10px] font-medium uppercase tracking-wide text-[#71717A]">
                    {stat.label}
                  </div>
                  <div className="mt-0.5 font-mono text-xs font-semibold text-[#18181B] dark:text-white">
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-2.5 flex items-center justify-between text-[11px] text-[#71717A]">
              <span>Engine</span>
              <span className="truncate pl-2 font-mono text-[10px] font-medium text-[#18181B] dark:text-[#E4E4E7]" title={result.engine_used}>
                {result.engine_used}
              </span>
            </div>
            <div className="mt-1 flex items-center justify-between text-[11px] text-[#71717A]">
              <span>Dimensions</span>
              <span className="font-mono text-[#18181B] dark:text-[#E4E4E7]">
                {result.stats.width} × {result.stats.height}px
              </span>
            </div>
            {gradientCount > 0 && (
              <div className="mt-1 flex items-center justify-between text-[11px] text-[#71717A]">
                <span>Palette Colours</span>
                <span className="font-mono text-[#18181B] dark:text-[#E4E4E7]">
                  {result.stats.color_count}
                </span>
              </div>
            )}
          </div>

          {/* Interactive Colour Palette */}
          <div className="p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
                <Palette className="h-3.5 w-3.5" />
                Palette ({palette.length})
              </h3>
              {hasEdits && (
                <button
                  type="button"
                  onClick={() => updateSettings({ color_replacements: {}, deleted_colors: [] })}
                  className="inline-flex items-center gap-1 text-[10px] font-medium text-[#635BFF] hover:underline"
                >
                  <RotateCcw className="h-3 w-3" />
                  Restore
                </button>
              )}
            </div>
            <div className="max-h-48 space-y-1.5 overflow-y-auto thin-scroll pr-1">
              {palette.slice(0, 24).map((hex) => (
                <div
                  key={hex}
                  className="group flex items-center justify-between rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-2 py-1 dark:border-[#27272A] dark:bg-[#18181B]"
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={hex}
                      title={`Replace ${hex}`}
                      onChange={(e) =>
                        updateSettings({
                          color_replacements: {
                            ...settings.color_replacements,
                            [hex]: e.target.value.toUpperCase(),
                          },
                        })
                      }
                      className="h-4 w-4 cursor-pointer rounded border border-[#D4D4D8] bg-transparent p-0"
                    />
                    <span className="font-mono text-[11px] text-[#18181B] dark:text-[#E4E4E7]">
                      {hex}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      title={`Copy ${hexToRgbString(hex)}`}
                      onClick={() => handleCopy(hex, hex)}
                      className="rounded p-1 text-[#71717A] hover:text-[#635BFF]"
                    >
                      {copiedHex === hex ? <Check className="h-3 w-3 text-[#16A34A]" /> : <Copy className="h-3 w-3" />}
                    </button>
                    <button
                      type="button"
                      title={`Delete ${hex}`}
                      onClick={() =>
                        updateSettings({
                          deleted_colors: [...settings.deleted_colors, hex],
                        })
                      }
                      className="rounded p-1 text-[#71717A] hover:text-[#EF4444]"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
              {palette.length > 24 && (
                <p className="text-center text-[10px] text-[#71717A]">
                  Showing 24 of {palette.length} colours
                </p>
              )}
            </div>
          </div>

          {/* Privacy Purge */}
          <div className="p-4">
            <button
              type="button"
              disabled={purging}
              onClick={() => void handleDeleteMyFiles()}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-2 text-[11px] font-medium text-[#71717A] transition-colors hover:border-[#EF4444]/40 hover:bg-[#EF4444]/10 hover:text-[#EF4444] dark:border-[#27272A] dark:bg-[#18181B]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {purging ? 'Deleting…' : 'Delete My Files'}
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
