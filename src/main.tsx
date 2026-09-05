import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import pdfiumWasmUrl from '@embedpdf/pdfium/pdfium.wasm?url';
import { App } from '@/app/App';
import { initI18n } from '@/app/i18n';
import { configurePdfium, getPdfium } from '@/engine/pdfium/module';
import { getPlatform, isTauri, setPlatform } from '@/platform';
import { setFallbackFontSource, setLocalFontProvider } from '@/engine/text/config';
import '@/app/styles.css';

configurePdfium({ wasmUrl: new URL(pdfiumWasmUrl, window.location.href).href });
// Warm the engine while the UI boots.
void getPdfium().catch(() => {});

async function boot() {
  if (isTauri()) {
    const { tauriPlatform } = await import('@/platform/tauri');
    setPlatform(tauriPlatform);
  }
  const platform = getPlatform();
  setFallbackFontSource({ url: platform.assetUrl('fonts/NotoSans-Regular.ttf') });
  if (platform.isDesktop()) {
    setLocalFontProvider({
      list: () => platform.listLocalFonts(),
      read: (id) => platform.readLocalFont(id),
    });
  }
  await initI18n();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

if (import.meta.env.DEV) {
  // Debug handles for the browser console and end-to-end tests.
  void Promise.all([
    import('@/app/editor/editorSession'),
    import('@/app/stores/documentStore'),
    import('@/app/stores/viewStore'),
    import('@/app/stores/annotationStore'),
    import('@/app/stores/uiStore'),
  ]).then(([session, docStore, view, annot, ui]) => {
    (window as unknown as { __otp: unknown }).__otp = {
      editorStore: session.editorStore,
      isEditorAttached: session.isEditorAttached,
      documentStore: docStore.useDocumentStore,
      viewStore: view.useViewStore,
      annotationStore: annot.useAnnotationStore,
      uiStore: ui.useUiStore,
    };
  });
}

void boot();
