import React from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { useConverterStore } from '../../store/useConverterStore';
import type { ThemeMode } from '../../types';
import { cn } from '../../utils/format';

const OPTIONS: { mode: ThemeMode; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { mode: 'light', label: 'Light mode', icon: Sun },
  { mode: 'dark', label: 'Dark mode', icon: Moon },
  { mode: 'system', label: 'System theme', icon: Monitor },
];

export function ThemeToggle() {
  const theme = useConverterStore((s) => s.theme);
  const setTheme = useConverterStore((s) => s.setTheme);

  const cycle = () => {
    const order: ThemeMode[] = ['light', 'dark', 'system'];
    const next = order[(order.indexOf(theme) + 1) % order.length];
    setTheme(next);
  };

  const active = OPTIONS.find((o) => o.mode === theme) ?? OPTIONS[2];
  const Icon = active.icon;

  return (
    <button
      type="button"
      onClick={cycle}
      title={`Theme: ${active.label} (click to switch)`}
      aria-label={`Switch theme, current: ${active.label}`}
      className={cn(
        'inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors',
        'border-[#E4E4E7] bg-white text-[#52525B] hover:border-[#635BFF]/40 hover:text-[#18181B]',
        'dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA] dark:hover:border-[#635BFF]/50 dark:hover:text-white',
      )}
    >
      <Icon className="h-4 w-4" />
    </button>
  );
}
