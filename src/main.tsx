import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import pdfiumWasmUrl from '@embedpdf/pdfium/pdfium.wasm?url';
import { App } from '@/app/App';
import { initI18n } from '@/app/i18n';
import { configurePdfium, getPdfium } from '@/engine/pdfium/module';
import { isTauri, setPlatform } from '@/platform';
import '@/app/styles.css';

configurePdfium({ wasmUrl: new URL(pdfiumWasmUrl, window.location.href).href });
// Warm the engine while the UI boots.
void getPdfium().catch(() => {});

async function boot() {
  if (isTauri()) {
    const { tauriPlatform } = await import('@/platform/tauri');
    setPlatform(tauriPlatform);
  }
  await initI18n();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void boot();
