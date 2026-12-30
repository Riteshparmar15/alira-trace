/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        violet: {
          brand: '#635BFF',
          secondary: '#8B5CF6',
          hover: '#5249F5',
        },
        midnight: '#09090B',
        surface: {
          dark: '#111113',
          elevated: '#18181B',
          light: '#FAFAFA',
        },
        border: {
          light: '#E4E4E7',
          dark: '#27272A',
        },
        semantic: {
          success: '#16A34A',
          warning: '#F59E0B',
          error: '#EF4444',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        heading: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        subtle: '0 1px 2px 0 rgba(0,0,0,0.04)',
        elevated: '0 8px 30px -12px rgba(9,9,11,0.14)',
        glow: '0 0 0 1px rgba(99,91,255,0.28), 0 12px 32px -12px rgba(99,91,255,0.3)',
      },
    },
  },
  plugins: [],
};
