import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import pdfiumWasmUrl from '@embedpdf/pdfium/pdfium.wasm?url';
import { App } from '@/app/App';
import { initI18n } from '@/app/i18n';
import { configurePdfium, getPdfium } from '@/engine/pdfium/module';
import { getPlatform, isTauri, setPlatform } from '@/platform';
import { setCjkRegion, setRegionalFontSource, setRareHanFontSource, setFallbackFontSource, setLocalFontProvider, type CjkRegion } from '@/engine/text/config';
import { REGIONAL_FONTS, loadRegionalFont } from '@/engine/fonts/fallback';
import { registerBundledFont } from '@/engine/text/util/localFonts';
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
  for (const region of Object.keys(REGIONAL_FONTS) as CjkRegion[]) {
    const font = REGIONAL_FONTS[region];
    setRegionalFontSource(region, { url: platform.assetUrl(font.asset), sha256: font.sha256, cache: true });
    registerBundledFont(font.family, async () => (await loadRegionalFont(region))?.bytes ?? null);
  }
  setRareHanFontSource({ url: platform.assetUrl('fonts/RareHan.ttf'), cache: true,
    sha256: '19de0e60569f26b2f04f489fef0be45fda37440353b4a28495aabf45acb77e7e' });
  let region: CjkRegion = /^ja/i.test(navigator.language) ? 'JP' : /^zh-(TW|HK|MO|Hant)/i.test(navigator.language) ? 'TC' : 'SC';
  try {
    const saved = localStorage.getItem('gladoffice-pdf-cjk-region');
    if (saved === 'SC' || saved === 'TC' || saved === 'JP') region = saved;
  } catch { /* Browser storage is optional. */ }
  setCjkRegion(region);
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
