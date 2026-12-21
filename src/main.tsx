import '@fontsource-variable/instrument-sans/index.css';
import '@fontsource/commit-mono/latin-400.css';
import './theme/theme.css';
import './theme/app.css';
import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';

let extra: ReactNode = null;
if (import.meta.env.DEV) {
  const { installFixtures, requestedMode } = await import('./dev/fixtures.ts');
  const mode = requestedMode();
  if (mode) {
    installFixtures(mode);
    const { DataSwitch } = await import('./dev/DataSwitch.tsx');
    extra = <DataSwitch />;
  }
}

createRoot(document.getElementById('root')!).render(<StrictMode><App />{extra}</StrictMode>);

// Caches the app's own files so it keeps working without a network.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('./sw.js').catch(() => undefined));
}
