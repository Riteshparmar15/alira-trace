import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Cpu,
  Layers,
  Palette,
  ShieldCheck,
  Sliders,
  Sparkles,
  Zap,
} from 'lucide-react';
import { UploadDropzone } from '../components/converter/UploadDropzone';
import { useConverterStore } from '../store/useConverterStore';

const PIPELINE_STEPS = [
  {
    name: 'Exact Geometry Snapping',
    tag: 'Crisp',
    desc: 'Algebraic circle fitting replaces wobbly pixel arcs with mathematically exact SVG circular paths.',
  },
  {
    name: 'Gradient Reconstruction',
    tag: 'Metallic',
    desc: 'Detects linear, radial, and chrome annular ring lighting to emit smooth multi-stop SVG gradients instead of flat grey bands.',
  },
  {
    name: 'Cubic Bézier Fitting',
    tag: 'Smooth',
    desc: 'Rust-compiled VTracer spline tracing generates clean, editable vector curves with preserved holes and sharp corners.',
  },
  {
    name: 'Anti-Alias Unmixing',
    tag: 'Clean',
    desc: 'Eroded interior pixel sampling prevents edge-bleed halos on transparent logos, emblems, and thin signatures.',
  },
  {
    name: 'Strict SVG Validation',
    tag: 'Pure SVG',
    desc: 'Automated XML verification guarantees zero embedded raster images, zero base64 blobs, and zero external references.',
  },
  {
    name: 'Live Pixel Verification',
    tag: 'Measured',
    desc: 'Rasterizes the resulting SVG directly in your browser to report genuine pixel match, colour accuracy, and alpha match.',
  },
];

const FEATURES = [
  {
    icon: Cpu,
    title: 'Genuine Vector Engine',
    desc: 'Powered by Rust-compiled VTracer cubic Bézier spline tracing and OpenCV preprocessing. Zero embedded rasters or base64 fakes.',
  },
  {
    icon: Palette,
    title: 'Interactive Palette Editor',
    desc: 'Extract every colour from the generated SVG, copy HEX/RGB values, replace individual colours, or remove unwanted layers live.',
  },
  {
    icon: Sliders,
    title: 'Studio-Grade Controls',
    desc: 'Fine-tune speckle filtering, corner threshold, curve smoothness, brightness, contrast, denoise, and connected background removal.',
  },
  {
    icon: Layers,
    title: '3200% Inspector Canvas',
    desc: 'Compare raster and SVG with a synchronized before/after slider, split view, wireframe outline mode, and transparency checkerboard.',
  },
  {
    icon: ShieldCheck,
    title: 'Pure SVG Only',
    desc: 'Every image converts strictly to a clean, validated .svg vector file with zero embedded rasters and automatic 30-minute cleanup.',
  },
];

const FORMATS = [
  'PNG', 'JPG / JPEG', 'WEBP', 'BMP', 'GIF', 'TIFF / TIF', 'ICO', 'JFIF', 'PPM / PGM / PBM', 'TGA', 'PSD (flattened)',
];

const FAQS = [
  {
    q: 'Are the generated SVG files genuinely editable vectors?',
    a: 'Yes. Every conversion passes automated XML validation verifying that it contains real SVG vector geometry (<path>) with zero embedded raster images, zero base64 data URIs, and zero external references.',
  },
  {
    q: 'Can I open the downloaded SVG in Figma, Illustrator, or Inkscape?',
    a: 'Yes. Enable "Group by Colour" in the SVG Output panel to organize paths cleanly by fill colour for effortless editing in Figma, Adobe Illustrator, or Inkscape.',
  },
  {
    q: 'How long are uploaded images kept on the server?',
    a: 'Temporary files are automatically purged after 30 minutes. You can also delete all files from your current session immediately using the "Delete My Files" button in the inspector.',
  },
  {
    q: 'Does ALIRA TRACE preserve transparency?',
    a: 'Yes. Alpha transparency in PNG, WEBP, GIF, and ICO files is preserved throughout analysis, preprocessing, colour quantization, and final vector tracing.',
  },
];

export function HomePage() {
  const navigate = useNavigate();
  const setSourceFile = useConverterStore((s) => s.setSourceFile);

  const handleFile = (file: File) => {
    setSourceFile(file);
    navigate('/convert');
  };

  return (
    <div className="bg-[#FAFAFA] dark:bg-[#09090B]">
      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-[#E4E4E7] dark:border-[#27272A]">
        <div className="pointer-events-none absolute inset-x-0 -top-32 mx-auto h-96 max-w-4xl rounded-full bg-[#635BFF]/[0.07] blur-3xl dark:bg-[#635BFF]/[0.12]" />

        <div className="relative mx-auto max-w-5xl px-4 pt-16 pb-20 text-center sm:px-6 sm:pt-24 sm:pb-24">
          <div className="mb-5 inline-flex items-center gap-1.5 rounded-full border border-[#635BFF]/25 bg-white px-3.5 py-1 text-xs font-semibold text-[#635BFF] shadow-subtle dark:border-[#635BFF]/40 dark:bg-[#18181B]">
            <Sparkles className="h-3.5 w-3.5" />
            Professional Image Vectorization
          </div>

          <h1 className="mx-auto max-w-3xl font-heading text-4xl font-extrabold tracking-tight text-[#18181B] dark:text-white sm:text-6xl">
            Turn Pixels Into{' '}
            <span className="bg-gradient-to-r from-[#635BFF] to-[#8B5CF6] bg-clip-text text-transparent">
              Precision.
            </span>
          </h1>

          <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-[#71717A] dark:text-[#A1A1AA] sm:text-lg">
            Transform images, logos, illustrations, and signatures into clean, editable, and infinitely scalable SVG vector graphics.
          </p>

          <p className="mt-2 font-mono text-xs font-medium tracking-widest text-[#635BFF] uppercase">
            Convert. Refine. Scale.
          </p>

          <div className="mx-auto mt-10 max-w-2xl text-left">
            <UploadDropzone onFileSelected={handleFile} />
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <div className="text-center">
          <h2 className="font-heading text-2xl font-bold text-[#18181B] dark:text-white sm:text-3xl">
            How ALIRA TRACE Works
          </h2>
          <p className="mt-2 text-sm text-[#71717A] dark:text-[#A1A1AA]">
            Three focused steps from raster pixels to clean vector geometry.
          </p>
        </div>

        <div className="mt-12 grid gap-6 md:grid-cols-3">
          {[
            {
              step: '01',
              title: 'Upload.',
              desc: 'Drop a PNG, JPG, WEBP, logo, signature, or paste directly from clipboard. Analysis runs automatically.',
            },
            {
              step: '02',
              title: 'Refine.',
              desc: 'Our all-in-one engine auto-tunes gradients, circles, and Bézier curves. Optionally fine-tune accuracy or edit colours live.',
            },
            {
              step: '03',
              title: 'Download.',
              desc: 'Inspect paths at up to 3200% zoom, then download your clean, editable SVG file.',
            },
          ].map((item) => (
            <div
              key={item.step}
              className="rounded-2xl border border-[#E4E4E7] bg-white p-6 shadow-subtle dark:border-[#27272A] dark:bg-[#111113]"
            >
              <span className="font-mono text-xs font-semibold text-[#635BFF]">{item.step}</span>
              <h3 className="mt-2 font-heading text-xl font-bold text-[#18181B] dark:text-white">
                {item.title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                {item.desc}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* All-in-One Engine Architecture */}
      <section id="modes" className="border-y border-[#E4E4E7] bg-white py-20 dark:border-[#27272A] dark:bg-[#111113]">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="max-w-2xl">
            <h2 className="font-heading text-2xl font-bold text-[#18181B] dark:text-white sm:text-3xl">
              One Unified Precision Engine
            </h2>
            <p className="mt-2 text-sm text-[#71717A] dark:text-[#A1A1AA]">
              No mode guessing. Upload any image and ALIRA TRACE automatically combines every stage needed for an accurate, production-ready SVG.
            </p>
          </div>

          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {PIPELINE_STEPS.map((m) => (
              <div
                key={m.name}
                className="rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-5 dark:border-[#27272A] dark:bg-[#18181B]"
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-heading text-sm font-bold text-[#18181B] dark:text-white">
                    {m.name}
                  </h3>
                  <span className="rounded-full bg-[#635BFF]/10 px-2 py-0.5 text-[10px] font-semibold text-[#635BFF]">
                    {m.tag}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                  {m.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <div className="text-center">
          <h2 className="font-heading text-2xl font-bold text-[#18181B] dark:text-white sm:text-3xl">
            Clean Image-to-SVG Features
          </h2>
          <p className="mt-2 text-sm text-[#71717A] dark:text-[#A1A1AA]">
            Focused exclusively on turning any supported image into a crisp, editable SVG file.
          </p>
        </div>

        <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => {
            const Icon = f.icon;
            return (
              <div
                key={f.title}
                className="rounded-2xl border border-[#E4E4E7] bg-white p-6 dark:border-[#27272A] dark:bg-[#111113]"
              >
                <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-[#635BFF]/10 text-[#635BFF]">
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="font-heading text-base font-bold text-[#18181B] dark:text-white">
                  {f.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                  {f.desc}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Supported Formats */}
      <section id="formats" className="border-y border-[#E4E4E7] bg-white py-16 dark:border-[#27272A] dark:bg-[#111113]">
        <div className="mx-auto max-w-5xl px-4 text-center sm:px-6">
          <h2 className="font-heading text-xl font-bold text-[#18181B] dark:text-white sm:text-2xl">
            Supported Input Formats
          </h2>
          <p className="mt-2 text-sm text-[#71717A] dark:text-[#A1A1AA]">
            Runtime-verified decoders with automatic transparency handling and decompression protection.
          </p>
          <div className="mt-7 flex flex-wrap justify-center gap-2.5">
            {FORMATS.map((fmt) => (
              <span
                key={fmt}
                className="rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 font-mono text-xs font-medium text-[#18181B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#E4E4E7]"
              >
                {fmt}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="mx-auto max-w-3xl px-4 py-20 sm:px-6">
        <h2 className="text-center font-heading text-2xl font-bold text-[#18181B] dark:text-white sm:text-3xl">
          Frequently Asked Questions
        </h2>
        <div className="mt-10 divide-y divide-[#E4E4E7] rounded-2xl border border-[#E4E4E7] bg-white dark:divide-[#27272A] dark:border-[#27272A] dark:bg-[#111113]">
          {FAQS.map((item) => (
            <div key={item.q} className="p-6">
              <h3 className="font-heading text-sm font-bold text-[#18181B] dark:text-white">
                {item.q}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#71717A] dark:text-[#A1A1AA]">
                {item.a}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Final CTA */}
      <section className="mx-auto max-w-5xl px-4 pb-24 sm:px-6">
        <div className="rounded-3xl border border-[#635BFF]/20 bg-[#09090B] px-6 py-16 text-center text-white shadow-elevated">
          <div className="mx-auto mb-4 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#635BFF]/20 text-[#8B5CF6]">
            <Zap className="h-5 w-5" />
          </div>
          <h2 className="font-heading text-3xl font-bold tracking-tight sm:text-4xl">
            Ready to Go Beyond Pixels?
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-sm text-[#A1A1AA]">
            Open the studio workspace and convert your first image into clean, editable SVG paths in milliseconds.
          </p>
          <button
            type="button"
            onClick={() => navigate('/convert')}
            className="mt-8 inline-flex items-center gap-2 rounded-xl bg-[#635BFF] px-6 py-3 text-sm font-semibold text-white shadow-lg transition-colors hover:bg-[#5249F5]"
          >
            Convert Your First Image
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </section>
    </div>
  );
}
