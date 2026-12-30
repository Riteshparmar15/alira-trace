import React from 'react';
import { Link } from 'react-router-dom';
import { AliraLogo } from '../brand/AliraLogo';

export function Footer() {
  return (
    <footer className="border-t border-[#E4E4E7] bg-white dark:border-[#27272A] dark:bg-[#09090B]">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
        <div className="grid gap-10 md:grid-cols-4">
          <div className="md:col-span-2">
            <AliraLogo size={28} />
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
              Professional image vectorization engineered for clean, editable, infinitely scalable SVG paths.
              Convert. Refine. Scale.
            </p>
            <p className="mt-4 text-xs font-medium text-[#71717A] dark:text-[#71717A]">
              A product by <span className="font-semibold text-[#18181B] dark:text-white">ALIRA DIGITAL</span>
            </p>
          </div>

          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-[#18181B] dark:text-white">
              Product
            </h4>
            <ul className="mt-3 space-y-2 text-sm text-[#71717A] dark:text-[#A1A1AA]">
              <li>
                <Link to="/convert" className="hover:text-[#635BFF]">
                  Image to SVG Converter
                </Link>
              </li>
              <li>
                <a href="#modes" className="hover:text-[#635BFF]">
                  All-in-One Engine
                </a>
              </li>
              <li>
                <a href="#features" className="hover:text-[#635BFF]">
                  Quality Controls
                </a>
              </li>
              <li>
                <a href="#formats" className="hover:text-[#635BFF]">
                  Supported Formats
                </a>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-[#18181B] dark:text-white">
              Developers &amp; Privacy
            </h4>
            <ul className="mt-3 space-y-2 text-sm text-[#71717A] dark:text-[#A1A1AA]">
              <li>
                <a href="/api/v1/health" target="_blank" rel="noreferrer" className="hover:text-[#635BFF]">
                  API Health Status
                </a>
              </li>
              <li>
                <a href="/docs" target="_blank" rel="noreferrer" className="hover:text-[#635BFF]">
                  OpenAPI / Swagger Docs
                </a>
              </li>
              <li>
                <a href="#faq" className="hover:text-[#635BFF]">
                  30-min Auto Cleanup Policy
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-col items-start justify-between gap-3 border-t border-[#E4E4E7] pt-6 text-xs text-[#71717A] dark:border-[#27272A] sm:flex-row sm:items-center">
          <span>© {new Date().getFullYear()} ALIRA TRACE · ALIRA DIGITAL. All rights reserved.</span>
          <span className="font-mono text-[11px]">V1.0 MVP · Genuine Cubic Bézier Vectorization</span>
        </div>
      </div>
    </footer>
  );
}
