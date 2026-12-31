import React, { useState } from 'react';
import { Check, ChevronDown, ChevronRight, Sliders, Sparkles } from 'lucide-react';
import { useConverterStore } from '../../store/useConverterStore';
import type { ColorMode, ConversionMode } from '../../types';
import { cn } from '../../utils/format';

interface ModePreset {
  id: ConversionMode;
  label: string;
  hint: string;
  tooltip?: string;
  simplify: number;
  watershed_detail: number;
  max_colors: number | null;
  color_mode: ColorMode;
}

const MODE_PRESETS: ModePreset[] = [
  {
    id: 'logo_precision',
    label: 'Smooth Gradient',
    hint: 'Metallic & shaded logos: 15° ring arcs, 2D multi-layer gradients & closed-loop refinement.',
    simplify: 1.5,
    watershed_detail: 145,
    max_colors: 24,
    color_mode: 'original',
  },
  {
    id: 'web_optimized',
    label: 'Logo',
    hint: 'Flat icons & marks: VTracer watershed stacked layers with clean edges.',
    simplify: 1.2,
    watershed_detail: 96,
    max_colors: 12,
    color_mode: 'original',
  },
  {
    id: 'high_quality',
    label: 'Illustration',
    hint: 'Posters & multi-colour artwork: seamless overlapping cubic Bézier curves.',
    simplify: 1.0,
    watershed_detail: 160,
    max_colors: 48,
    color_mode: 'original',
  },
  {
    id: 'ultra_precision',
    label: 'Photo',
    hint: 'Photographs & rich scenes: high-detail watershed segmentation, full colour.',
    simplify: 1.0,
    watershed_detail: 210,
    max_colors: null,
    color_mode: 'original',
  },
  {
    id: 'artistic_vector',
    label: 'Line Art',
    hint: 'Sketches, scans & signatures: adaptive Bradley–Roth B&W spline tracing.',
    simplify: 0.8,
    watershed_detail: 128,
    max_colors: null,
    color_mode: 'bw',
  },
  {
    id: 'exact_pixel',
    label: 'Exact 100%',
    hint: 'Lossless 2D run-length <rect> vectors — guaranteed 100.0% pixel & color fidelity, larger file size.',
    tooltip: 'Lossless run-length SVG vectors — guaranteed 100.0% pixel & color fidelity, larger file size',
    simplify: 0.5,
    watershed_detail: 128,
    max_colors: null,
    color_mode: 'original',
  },
];

const COLOR_MODES: { value: ColorMode; label: string }[] = [
  { value: 'original', label: 'Auto Full Colour + Gradients' },
  { value: 'bw', label: 'Black & White Ink' },
  { value: 'grayscale', label: 'Grayscale' },
  { value: 'single', label: 'Single Colour' },
  { value: '2', label: '2 Colours' },
  { value: '4', label: '4 Colours' },
  { value: '8', label: '8 Colours' },
  { value: '16', label: '16 Colours' },
  { value: '32', label: '32 Colours' },
  { value: '64', label: '64 Colours' },
];

function Section({
  title,
  defaultOpen = true,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-[#E4E4E7] dark:border-[#27272A]">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex w-full items-center justify-between px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-[#52525B] hover:text-[#18181B] dark:text-[#A1A1AA] dark:hover:text-white"
      >
        <span>{title}</span>
        {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
      </button>
      {open && <div className="space-y-3.5 px-4 pb-4">{children}</div>}
    </div>
  );
}

function SliderField({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (val: number) => void;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-xs">
        <span className="font-medium text-[#3F3F46] dark:text-[#D4D4D8]">{label}</span>
        <span className="font-mono text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
          {value}
          {unit}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="alira-slider"
      />
    </div>
  );
}

function ToggleRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (val: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-2 text-xs">
      <div className="min-w-0">
        <span className="block font-medium text-[#3F3F46] dark:text-[#D4D4D8]">{label}</span>
        {hint && <span className="block text-[10px] text-[#71717A]">{hint}</span>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors',
          checked ? 'bg-[#635BFF]' : 'bg-[#D4D4D8] dark:bg-[#3F3F46]',
        )}
      >
        <span
          className={cn(
            'inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform',
            checked ? 'translate-x-4' : 'translate-x-1',
          )}
        />
      </button>
    </label>
  );
}

function accuracyLabel(detail: number): string {
  if (detail <= 3) return 'Compact';
  if (detail <= 6) return 'Balanced';
  if (detail <= 8) return 'High Accuracy';
  return 'Maximum';
}

export function LeftSidebar() {
  const settings = useConverterStore((s) => s.settings);
  const updateSettings = useConverterStore((s) => s.updateSettings);
  const result = useConverterStore((s) => s.result);

  const strategies = result?.strategies_applied ?? [];
  const activeModeId: ConversionMode =
    settings.mode === 'smart_auto' ? 'logo_precision' : settings.mode;
  const activePreset = MODE_PRESETS.find((m) => m.id === activeModeId) ?? MODE_PRESETS[0];
  const isSmoothGradient = activeModeId === 'logo_precision';
  const isLineArt = activeModeId === 'artistic_vector' || settings.color_mode === 'bw';
  const isExactPixel = activeModeId === 'exact_pixel';

  const selectMode = (preset: ModePreset) => {
    updateSettings({
      mode: preset.id,
      use_mode_preset: true,
      simplify: preset.simplify,
      watershed_detail: preset.watershed_detail,
      max_colors: preset.max_colors,
      color_mode: preset.color_mode,
    });
  };

  return (
    <aside className="thin-scroll h-full w-full overflow-y-auto border-r border-[#E4E4E7] bg-white dark:border-[#27272A] dark:bg-[#111113] lg:w-[280px] lg:shrink-0">
      <div className="flex items-center gap-2 border-b border-[#E4E4E7] px-4 py-3 dark:border-[#27272A]">
        <Sliders className="h-4 w-4 text-[#635BFF]" />
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[#18181B] dark:text-white">
          Precision Controls
        </h2>
      </div>

      {/* 5-Mode Commercial Vectorization Pill Selector */}
      <div className="border-b border-[#E4E4E7] p-4 dark:border-[#27272A]">
        <div className="mb-2.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#52525B] dark:text-[#A1A1AA]">
          <Sparkles className="h-3.5 w-3.5 text-[#635BFF]" />
          <span>Vectorization Mode</span>
        </div>

        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Vectorization mode">
          {MODE_PRESETS.map((preset) => {
            const active = activeModeId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                role="tab"
                aria-selected={active}
                title={preset.tooltip ?? preset.hint}
                onClick={() => selectMode(preset)}
                className={cn(
                  'rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-all',
                  active
                    ? 'border-[#635BFF] bg-[#635BFF] text-white shadow-sm'
                    : 'border-[#E4E4E7] bg-[#FAFAFA] text-[#3F3F46] hover:border-[#635BFF]/50 hover:text-[#18181B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#D4D4D8] dark:hover:text-white',
                )}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <p className="mt-2.5 rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-2.5 py-2 text-[10px] leading-snug text-[#52525B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA]">
          {activePreset.hint}
        </p>

        {strategies.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1">
            {strategies.map((s) => (
              <span
                key={s}
                className="inline-flex items-center gap-1 rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-1.5 py-0.5 text-[10px] font-medium text-[#3F3F46] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#E4E4E7]"
              >
                <Check className="h-2.5 w-2.5 text-[#16A34A]" />
                {s}
              </span>
            ))}
          </div>
        )}

        {/* Primary Fine-Tune Sliders */}
        <div className="mt-4 space-y-3.5">
          {isSmoothGradient && (
            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="font-semibold text-[#18181B] dark:text-white">Accuracy / Detail</span>
                <span className="rounded bg-[#635BFF]/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#635BFF]">
                  {accuracyLabel(settings.detail_level)} ({settings.detail_level}/10)
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={10}
                step={1}
                value={settings.detail_level}
                onChange={(e) =>
                  updateSettings({
                    detail_level: Number(e.target.value),
                    use_mode_preset: true,
                  })
                }
                className="alira-slider"
              />
              <div className="mt-1 flex justify-between text-[10px] text-[#71717A]">
                <span>Smaller SVG</span>
                <span>Maximum Match</span>
              </div>
            </div>
          )}

          {!isExactPixel && (
            <SliderField
              label="Curve Smoothness"
              value={settings.simplify}
              min={0.5}
              max={2.5}
              step={0.1}
              onChange={(v) => updateSettings({ simplify: v })}
            />
          )}

          {!isLineArt && !isExactPixel && (
            <SliderField
              label="Detail Level"
              value={settings.watershed_detail}
              min={64}
              max={220}
              step={4}
              onChange={(v) => updateSettings({ watershed_detail: v })}
            />
          )}

          {!isLineArt && !isExactPixel && (
            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="font-medium text-[#3F3F46] dark:text-[#D4D4D8]">Max Colors</span>
                <div className="flex items-center gap-1.5">
                  {settings.max_colors !== null && (
                    <span className="font-mono text-[11px] text-[#71717A] dark:text-[#A1A1AA]">
                      {settings.max_colors}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      updateSettings({
                        max_colors: settings.max_colors === null ? activePreset.max_colors ?? 24 : null,
                      })
                    }
                    className={cn(
                      'rounded border px-1.5 py-0.5 text-[9px] font-semibold transition-colors',
                      settings.max_colors === null
                        ? 'border-[#635BFF] bg-[#635BFF] text-white'
                        : 'border-[#E4E4E7] text-[#71717A] hover:border-[#635BFF]/50 dark:border-[#27272A]',
                    )}
                  >
                    Auto
                  </button>
                </div>
              </div>
              <input
                type="range"
                min={4}
                max={128}
                step={4}
                value={settings.max_colors ?? 48}
                onChange={(e) => updateSettings({ max_colors: Number(e.target.value) })}
                className="alira-slider"
              />
            </div>
          )}
        </div>
      </div>

      {/* Essential Options */}
      <Section title="Core Options" defaultOpen={true}>
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[#3F3F46] dark:text-[#D4D4D8]">
            Colour Mode
          </label>
          <select
            value={settings.color_mode}
            onChange={(e) =>
              updateSettings({
                color_mode: e.target.value as ColorMode,
                use_mode_preset: true,
              })
            }
            className="w-full rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-2.5 py-1.5 text-xs font-medium text-[#18181B] focus:border-[#635BFF] focus:outline-none dark:border-[#27272A] dark:bg-[#18181B] dark:text-white"
          >
            {COLOR_MODES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>

        {(settings.color_mode === 'bw' || settings.color_mode === 'single' || isLineArt) && (
          <SliderField
            label="Ink Threshold"
            value={settings.threshold}
            min={10}
            max={245}
            onChange={(v) => updateSettings({ threshold: v })}
          />
        )}

        {settings.color_mode === 'single' && (
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-[#3F3F46] dark:text-[#D4D4D8]">Ink Colour</span>
            <input
              type="color"
              value={settings.single_color}
              onChange={(e) => updateSettings({ single_color: e.target.value })}
              className="h-6 w-10 cursor-pointer rounded border border-[#E4E4E7] bg-transparent dark:border-[#27272A]"
            />
          </div>
        )}

        {isSmoothGradient && (
          <>
            <ToggleRow
              label="Preserve Smooth Gradients"
              hint="PCA multi-stop metallic & fade fills"
              checked={settings.reconstruct_gradients}
              onChange={(v) => updateSettings({ reconstruct_gradients: v, use_mode_preset: true })}
            />

            <ToggleRow
              label="Snap Exact Circles"
              hint="Mathematically crisp rings & dots"
              checked={settings.snap_geometry}
              onChange={(v) => updateSettings({ snap_geometry: v, use_mode_preset: true })}
            />
          </>
        )}

        <ToggleRow
          label="Remove Background"
          hint="Make solid outer backdrop transparent"
          checked={settings.remove_background}
          onChange={(v) => updateSettings({ remove_background: v, use_mode_preset: true })}
        />

        {settings.remove_background && (
          <SliderField
            label="BG Tolerance"
            value={settings.bg_tolerance}
            min={4}
            max={90}
            onChange={(v) => updateSettings({ bg_tolerance: v })}
          />
        )}
      </Section>

      {/* Optional Fine-Tune Controls (hidden by default for clean simplicity) */}
      <Section title="Image Adjustments" defaultOpen={false}>
        <SliderField label="Brightness" value={settings.brightness} min={-60} max={60} onChange={(v) => updateSettings({ brightness: v })} />
        <SliderField label="Contrast" value={settings.contrast} min={-60} max={60} onChange={(v) => updateSettings({ contrast: v })} />
        <SliderField label="Sharpness" value={settings.sharpness} min={-60} max={80} onChange={(v) => updateSettings({ sharpness: v })} />
        <SliderField label="Denoise" value={settings.denoise} min={0} max={10} onChange={(v) => updateSettings({ denoise: v })} />
        <ToggleRow label="Invert Colours" checked={settings.invert_colors} onChange={(v) => updateSettings({ invert_colors: v })} />
      </Section>

      <Section title="SVG Output" defaultOpen={false}>
        <ToggleRow label="Responsive viewBox" checked={settings.responsive} onChange={(v) => updateSettings({ responsive: v })} />
        <ToggleRow label="Remove Metadata" checked={settings.remove_metadata} onChange={(v) => updateSettings({ remove_metadata: v })} />
        <ToggleRow
          label="Minify SVG"
          checked={settings.minify_svg}
          onChange={(v) => updateSettings({ minify_svg: v, pretty_print: v ? false : settings.pretty_print })}
        />
        <ToggleRow
          label="Pretty Print"
          checked={settings.pretty_print}
          onChange={(v) => updateSettings({ pretty_print: v, minify_svg: v ? false : settings.minify_svg })}
        />
      </Section>

      <Section title="Manual Tracing Overrides" defaultOpen={false}>
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[#3F3F46] dark:text-[#D4D4D8]">
            Curve Geometry
          </label>
          <div className="grid grid-cols-3 gap-1">
            {(['spline', 'polygon', 'pixel'] as const).map((cm) => (
              <button
                key={cm}
                type="button"
                onClick={() => updateSettings({ curve_mode: cm })}
                className={cn(
                  'rounded-md border py-1 text-[11px] font-medium capitalize transition-colors',
                  settings.curve_mode === cm
                    ? 'border-[#635BFF] bg-[#635BFF] text-white'
                    : 'border-[#E4E4E7] bg-[#FAFAFA] text-[#52525B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA]',
                )}
              >
                {cm}
              </button>
            ))}
          </div>
        </div>
        <SliderField label="Speckle Filter" value={settings.filter_speckle} min={0} max={32} onChange={(v) => updateSettings({ filter_speckle: v })} />
        <SliderField label="Colour Precision" value={settings.color_precision} min={1} max={8} onChange={(v) => updateSettings({ color_precision: v })} />
        <SliderField label="Layer Difference" value={settings.layer_difference} min={1} max={96} onChange={(v) => updateSettings({ layer_difference: v })} />
        <SliderField label="Corner Threshold" value={settings.corner_threshold} min={0} max={180} unit="°" onChange={(v) => updateSettings({ corner_threshold: v })} />
        <SliderField label="Length Threshold" value={settings.length_threshold} min={1} max={12} step={0.5} onChange={(v) => updateSettings({ length_threshold: v })} />
        <SliderField label="Decimal Precision" value={settings.path_precision} min={0} max={4} unit="dp" onChange={(v) => updateSettings({ path_precision: v })} />
      </Section>
    </aside>
  );
}
