// SPDX-License-Identifier: Apache-2.0
/**
 * The PDF editor as an GladOffice editor island. The shell loads this module in
 * its same-origin editor frame and calls mountEditor once per tab: one
 * document per frame, while the shell owns tabs, files, language and theme.
 */
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { EditorContext, EditorHandle } from '@gladoffice/platform';
import { htmlDir, htmlLang, isLang, type Lang } from '@gladoffice/i18n';
import pdfiumWasmUrl from '@embedpdf/pdfium/pdfium.wasm?url';
import { App } from '@/app/App';
import { changeLanguage, i18next, initI18n } from '@/app/i18n';
import { openFile } from '@/app/hooks/useFileActions';
import { useDocumentStore } from '@/app/stores/documentStore';
import { currentDocumentBytes, editorStore } from '@/app/editor/editorSession';
import { configurePdfium, getPdfium } from '@/engine/pdfium/module';
import { createBlankDocument } from '@/engine/pdfium/create';
import {
  setCjkRegion,
  setFallbackFontSource,
  setRareHanFontSource,
  setRegionalFontSource,
  type CjkRegion,
} from '@/engine/text/config';
import { REGIONAL_FONTS, loadRegionalFont } from '@/engine/fonts/fallback';
import { registerBundledFont } from '@/engine/text/util/localFonts';
import { setPlatform } from '@/platform';
import { gladofficePlatform } from './platform';
import { fontUrls } from './fonts';
import '@gladoffice/ui/tokens.css';
import '@/app/styles.css';
import './theme.css';

export type Theme = 'light' | 'dark';

/** The optional live-switch methods of the editor contract (docs/spec/architecture.md). */
export interface PdfEditorHandle extends EditorHandle {
  setLang(lang: Lang): Promise<void>;
  setTheme(theme: Theme): void;
}

/** Chinese and Japanese forms of shared ideographs follow the UI language. */
function cjkRegionFor(lang: Lang): CjkRegion {
  if (lang === 'zh') return 'SC';
  if (lang === 'zh-TW') return 'TC';
  if (lang === 'ja') return 'JP';
  return /^ja/i.test(navigator.language)
    ? 'JP'
    : /^zh-(TW|HK|MO|Hant)/i.test(navigator.language)
      ? 'TC'
      : 'SC';
}

function configureEngine(): void {
  configurePdfium({ wasmUrl: new URL(pdfiumWasmUrl, document.baseURI).href });
  // Warm the engine while the UI boots.
  void getPdfium().catch(() => {});
  setFallbackFontSource({ url: fontUrls.latin });
  for (const region of Object.keys(REGIONAL_FONTS) as CjkRegion[]) {
    const font = REGIONAL_FONTS[region];
    setRegionalFontSource(region, { url: fontUrls[region], sha256: font.sha256, cache: true });
    registerBundledFont(font.family, async () => (await loadRegionalFont(region))?.bytes ?? null);
  }
  setRareHanFontSource({
    url: fontUrls.rareHan,
    cache: true,
    sha256: '7349b5c24e496755ed5be6148e7d1aa73e7eb21dd67866d4e2fbb5151bfcd058',
  });
}

function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
}

/** Called only inside the shell's dedicated same-origin editor frame. */
export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
): Promise<PdfEditorHandle> {
  setPlatform(gladofficePlatform(context.platform));
  configureEngine();
  let lang: Lang = isLang(context.lang) ? context.lang : 'en';
  setCjkRegion(cjkRegionFor(lang));
  await initI18n(lang);

  const root = createRoot(container);
  root.render(createElement(App));
  if (context.file) {
    context.onTitle(context.file.name);
    await openFile({ name: context.file.name, bytes: context.file.bytes.slice() });
  } else {
    // New PDF from the shell: a blank page to write on (PDF-030)
    await openFile({ name: i18next.t('app.untitled'), bytes: await createBlankDocument() });
  }

  // Every change is reported, not only the first: the shell counts them to tell
  // whether the copy it just saved is still the latest.
  let adopting = false;
  let changes = 0;
  const changed = () => {
    if (adopting) return;
    changes++;
    context.onDirty(true);
  };
  const stopDocument = useDocumentStore.subscribe((state, previous) => {
    if (
      state.dirty &&
      (!previous.dirty ||
        state.revision !== previous.revision ||
        state.pageRevisions !== previous.pageRevisions)
    )
      changed();
    if (state.file && state.file.name !== previous.file?.name && !adopting)
      context.onTitle(state.file.name);
  });
  let editorPages = '';
  const stopEditor = editorStore.subscribe((state) => {
    const pages = state.pages.map((page) => page.revision).join();
    if (state.dirty && pages !== editorPages) changed();
    editorPages = pages;
  });

  // The shell's identity for this document; a Save As gives it a new one.
  const identity = { id: context.file?.id ?? crypto.randomUUID() };
  // After the shell wrote the file: adopt its identity and name, and when nothing
  // changed meanwhile, the saved bytes (an unchanged document then saves byte-identically).
  let lastSaved: { bytes: Uint8Array; changes: number } | undefined;
  const onSaveComplete = (event: Event) => {
    const detail = (
      event as CustomEvent<{ file?: { id?: string; name?: string }; clean?: boolean }>
    ).detail;
    const name = detail?.file?.name;
    if (typeof detail?.file?.id === 'string') identity.id = detail.file.id;
    const saved = lastSaved;
    const st = useDocumentStore.getState();
    if (!name || !st.file) return;
    if (!detail.clean || !saved || saved.changes !== changes) {
      st.setFile({ ...st.file, name });
      return;
    }
    adopting = true;
    void st
      .replaceBytes(saved.bytes)
      .then(() => {
        const now = useDocumentStore.getState();
        if (now.file) now.setFile({ name, bytes: saved.bytes });
        now.setDirty(false);
      })
      .finally(() => {
        adopting = false;
      });
  };
  window.addEventListener('gladoffice-save-complete', onSaveComplete);

  return {
    async save() {
      const st = useDocumentStore.getState();
      // Until the document is open (a password prompt, an error) its bytes stay
      // as they came; a new tab with nothing open yet saves as a blank page.
      const bytes = st.doc
        ? await currentDocumentBytes()
        : context.file
          ? context.file.bytes.slice()
          : await createBlankDocument();
      if (!bytes) throw new Error(i18next.t('app.saveFailed'));
      lastSaved = { bytes, changes };
      return {
        id: identity.id,
        name: st.file?.name ?? context.file?.name ?? 'Untitled.pdf',
        bytes: bytes.slice(),
        mimeType: 'application/pdf',
        lastModified: Date.now(),
      };
    },
    focus() {
      container
        .querySelector<HTMLElement>('[data-testid="page-stage"]')
        ?.focus({ preventScroll: true });
    },
    async setLang(next) {
      if (!isLang(next) || next === lang) return;
      await changeLanguage(next);
      lang = next;
      setCjkRegion(cjkRegionFor(next));
      document.documentElement.lang = htmlLang(next);
      document.documentElement.dir = htmlDir(next);
    },
    setTheme: applyTheme,
    dispose() {
      window.removeEventListener('gladoffice-save-complete', onSaveComplete);
      stopDocument();
      stopEditor();
      root.unmount();
      useDocumentStore.getState().close();
    },
  };
}
