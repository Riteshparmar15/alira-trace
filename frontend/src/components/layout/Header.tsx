import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { AliraLogo } from '../brand/AliraLogo';
import { ThemeToggle } from './ThemeToggle';
import { cn } from '../../utils/format';

export function Header() {
  const location = useLocation();
  const isConverter = location.pathname.startsWith('/convert');

  return (
    <header
      className={cn(
        'sticky top-0 z-40 border-b backdrop-blur-md transition-colors',
        'border-[#E4E4E7]/80 bg-[#FAFAFA]/85 dark:border-[#27272A]/80 dark:bg-[#09090B]/85',
      )}
    >
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:px-6">
        <Link to="/" className="flex items-center focus:outline-none">
          <AliraLogo size={28} />
        </Link>

        {!isConverter && (
          <nav className="hidden items-center gap-7 text-sm font-medium text-[#52525B] dark:text-[#A1A1AA] md:flex">
            <Link to="/convert" className="transition-colors hover:text-[#18181B] dark:hover:text-white">
              Converter
            </Link>
            <a href="#features" className="transition-colors hover:text-[#18181B] dark:hover:text-white">
              Features
            </a>
            <a href="#modes" className="transition-colors hover:text-[#18181B] dark:hover:text-white">
              Engine
            </a>
            <a href="#formats" className="transition-colors hover:text-[#18181B] dark:hover:text-white">
              Formats
            </a>
            <a href="#faq" className="transition-colors hover:text-[#18181B] dark:hover:text-white">
              FAQ
            </a>
          </nav>
        )}

        <div className="flex items-center gap-2.5">
          <ThemeToggle />
          {isConverter ? (
            <Link
              to="/"
              className="rounded-lg border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#F4F4F5] dark:border-[#27272A] dark:bg-[#18181B] dark:text-white dark:hover:bg-[#27272A]"
            >
              Home
            </Link>
          ) : (
            <Link
              to="/convert"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#635BFF] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition-all hover:bg-[#5249F5]"
            >
              Open Converter
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
