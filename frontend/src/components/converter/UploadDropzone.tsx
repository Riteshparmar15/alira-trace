import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ShieldCheck, Sparkles, UploadCloud } from 'lucide-react';
import { cn } from '../../utils/format';

export interface SampleAsset {
  name: string;
  label: string;
  path: string;
  mime: string;
}

const BASE = import.meta.env.BASE_URL || '/';

export const SAMPLE_ASSETS: SampleAsset[] = [
  { name: 'sample-metallic-emblem.png', label: 'Metallic Emblem', path: `${BASE}samples/sample-metallic-emblem.png`, mime: 'image/png' },
  { name: 'sample-gradient-icon.png', label: 'Gradient Icon', path: `${BASE}samples/sample-gradient-icon.png`, mime: 'image/png' },
  { name: 'sample-logo-transparent.png', label: 'Logo (Alpha)', path: `${BASE}samples/sample-logo-transparent.png`, mime: 'image/png' },
  { name: 'sample-signature.png', label: 'Signature', path: `${BASE}samples/sample-signature.png`, mime: 'image/png' },
  { name: 'sample-illustration.jpg', label: 'Illustration', path: `${BASE}samples/sample-illustration.jpg`, mime: 'image/jpeg' },
];

interface UploadDropzoneProps {
  onFileSelected: (file: File) => void;
  compact?: boolean;
  className?: string;
}

export function UploadDropzone({ onFileSelected, compact = false, className }: UploadDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [loadingSample, setLoadingSample] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const acceptFile = useCallback(
    (file: File | undefined | null) => {
      if (!file) return;
      if (file.size > 50 * 1024 * 1024) {
        setLocalError('File exceeds the 50 MB maximum upload limit.');
        return;
      }
      setLocalError(null);
      onFileSelected(file);
    },
    [onFileSelected],
  );

  // Support pasting images directly from clipboard
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) {
            e.preventDefault();
            acceptFile(f);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [acceptFile]);

  const loadSample = async (sample: SampleAsset) => {
    try {
      setLoadingSample(sample.name);
      setLocalError(null);
      const res = await fetch(sample.path);
      if (!res.ok) throw new Error('Unable to load sample image.');
      const blob = await res.blob();
      const file = new File([blob], sample.name, { type: sample.mime });
      onFileSelected(file);
    } catch {
      setLocalError('Could not load sample image. Please upload your own file.');
    } finally {
      setLoadingSample(null);
    }
  };

  return (
    <div className={cn('w-full', className)}>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          acceptFile(e.dataTransfer.files?.[0]);
        }}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        aria-label="Upload an image to convert to SVG"
        className={cn(
          'group relative flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed text-center transition-all',
          compact ? 'px-5 py-8' : 'px-6 py-12 sm:py-14',
          isDragging
            ? 'border-[#635BFF] bg-[#635BFF]/[0.06] shadow-glow'
            : 'border-[#D4D4D8] bg-white hover:border-[#635BFF]/60 hover:bg-[#FAFAFA] dark:border-[#27272A] dark:bg-[#111113] dark:hover:border-[#635BFF]/60 dark:hover:bg-[#18181B]',
        )}
      >
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/bmp,image/gif,image/tiff,image/x-icon,image/avif,image/heic,.psd,.tga,.ppm,.pgm,.pbm,.jfif"
          className="hidden"
          onChange={(e) => {
            acceptFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />

        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] text-[#635BFF] shadow-subtle transition-transform group-hover:scale-105 dark:border-[#27272A] dark:bg-[#18181B]">
          <UploadCloud className="h-6 w-6" />
        </div>

        <p className="font-heading text-base font-semibold text-[#18181B] dark:text-white">
          Drop your image here, <span className="text-[#635BFF]">browse files</span>, or paste (<kbd className="rounded border border-[#E4E4E7] bg-[#F4F4F5] px-1.5 py-0.5 font-mono text-[11px] dark:border-[#3F3F46] dark:bg-[#27272A]">Ctrl+V</kbd>)
        </p>

        <p className="mt-2 text-xs text-[#71717A] dark:text-[#A1A1AA]">
          Supports PNG, JPG, WEBP, BMP, GIF, TIFF, ICO, TGA, PSD &amp; more · Up to 50 MB / 40 MP
        </p>

        <div className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1 text-[11px] font-medium text-[#52525B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA]">
          <ShieldCheck className="h-3.5 w-3.5 text-[#16A34A]" />
          Auto-deleted after 30 minutes · Zero embedded rasters · Genuine SVG paths
        </div>
      </div>

      {localError && (
        <p className="mt-2 text-center text-xs font-medium text-[#EF4444]">{localError}</p>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
        <span className="inline-flex items-center gap-1 text-xs font-medium text-[#71717A] dark:text-[#A1A1AA]">
          <Sparkles className="h-3.5 w-3.5 text-[#635BFF]" />
          Try a real sample:
        </span>
        {SAMPLE_ASSETS.map((s) => (
          <button
            key={s.name}
            type="button"
            disabled={loadingSample === s.name}
            onClick={(e) => {
              e.stopPropagation();
              void loadSample(s);
            }}
            className={cn(
              'rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors',
              'border-[#E4E4E7] bg-white text-[#18181B] hover:border-[#635BFF]/50 hover:text-[#635BFF]',
              'dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#E4E4E7] dark:hover:border-[#635BFF]/60 dark:hover:text-[#A78BFA]',
              loadingSample === s.name && 'opacity-50',
            )}
          >
            {loadingSample === s.name ? 'Loading…' : s.label}
          </button>
        ))}
      </div>
    </div>
  );
}
