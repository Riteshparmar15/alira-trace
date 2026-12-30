import React from 'react';
import { cn } from '../../utils/format';

interface AliraLogoProps {
  variant?: 'horizontal' | 'symbol';
  tone?: 'auto' | 'violet' | 'dark' | 'light';
  className?: string;
  size?: number;
}

export function AliraSymbol({
  size = 28,
  tone = 'auto',
  className,
}: Omit<AliraLogoProps, 'variant'>) {
  const bgClass =
    tone === 'violet'
      ? 'fill-[#635BFF]'
      : tone === 'light'
      ? 'fill-white'
      : tone === 'dark'
      ? 'fill-[#09090B]'
      : 'fill-[#09090B] dark:fill-white';

  const letterClass =
    tone === 'violet'
      ? 'fill-white'
      : tone === 'light'
      ? 'fill-[#09090B]'
      : tone === 'dark'
      ? 'fill-white'
      : 'fill-white dark:fill-[#09090B]';

  const strokeBg =
    tone === 'violet'
      ? '#635BFF'
      : tone === 'light'
      ? '#FFFFFF'
      : tone === 'dark'
      ? '#09090B'
      : 'currentColor';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn('shrink-0', className)}
      aria-hidden="true"
    >
      <rect width="64" height="64" rx="16" className={bgClass} />
      <path d="M32 13L15 49H23L32 28.5L41 49H49L32 13Z" className={letterClass} />
      <path
        d="M17 39C24 31 40 31 47 39"
        stroke={tone === 'violet' ? '#FFFFFF' : '#635BFF'}
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      <circle
        cx="17"
        cy="39"
        r="3.5"
        fill={tone === 'violet' ? '#FFFFFF' : '#635BFF'}
        stroke={strokeBg}
        strokeWidth="1.2"
      />
      <circle
        cx="47"
        cy="39"
        r="3.5"
        fill={tone === 'violet' ? '#FFFFFF' : '#8B5CF6'}
        stroke={strokeBg}
        strokeWidth="1.2"
      />
      <rect
        x="29"
        y="10"
        width="6"
        height="6"
        rx="1.5"
        transform="rotate(45 32 13)"
        fill={tone === 'violet' ? '#FFFFFF' : '#635BFF'}
      />
    </svg>
  );
}

export function AliraLogo({
  variant = 'horizontal',
  tone = 'auto',
  size = 28,
  className,
}: AliraLogoProps) {
  if (variant === 'symbol') {
    return <AliraSymbol size={size} tone={tone} className={className} />;
  }

  return (
    <span className={cn('inline-flex items-center gap-2.5 select-none', className)}>
      <AliraSymbol size={size} tone={tone} />
      <span className="font-heading text-[15px] font-bold tracking-[0.06em] text-[#18181B] dark:text-white">
        ALIRA <span className="text-[#635BFF]">TRACE</span>
      </span>
    </span>
  );
}
