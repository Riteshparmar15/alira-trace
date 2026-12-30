import React, { useEffect } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { Footer } from './components/layout/Footer';
import { Header } from './components/layout/Header';
import { ConverterPage } from './pages/ConverterPage';
import { HomePage } from './pages/HomePage';
import { useConverterStore } from './store/useConverterStore';

function ThemeManager() {
  const theme = useConverterStore((s) => s.theme);

  useEffect(() => {
    const root = document.documentElement;
    const apply = (dark: boolean) => {
      root.classList.toggle('dark', dark);
    };

    if (theme === 'dark') {
      apply(true);
      return;
    }
    if (theme === 'light') {
      apply(false);
      return;
    }

    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    apply(mq.matches);
    const handler = (e: MediaQueryListEvent) => apply(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [theme]);

  return null;
}

function LayoutShell() {
  const location = useLocation();
  const isConverter = location.pathname.startsWith('/convert');

  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className="flex-1">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/convert" element={<ConverterPage />} />
          <Route path="*" element={<HomePage />} />
        </Routes>
      </main>
      {!isConverter && <Footer />}
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <ThemeManager />
      <LayoutShell />
    </BrowserRouter>
  );
}
