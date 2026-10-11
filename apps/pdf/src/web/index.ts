// SPDX-License-Identifier: Apache-2.0
/**
 * The PDF editor as an GladOffice editor island. The shell loads this module in
 * its same-origin editor frame and calls mountEditor once per tab: one
 * document per frame, while the shell owns tabs, files, language and theme.
 */
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type {
  EditorContext,
  EditorHandle,
  EditorOutputReservation,
  OfficeFile,
} from '@gladoffice/platform';
import { htmlDir, htmlLang, isLang, type Lang } from '@gladoffice/i18n';
import pdfiumWasmUrl from '@embedpdf/pdfium/pdfium.wasm?url';
import { App } from '@/app/App';
import { createPdfAgentSurface } from '@/app/ai/agent-surface';
import { installPdfAgentEntry } from '@/app/components/ai/pdf-agent-entry';
import { pdfMutationGate, reservePdfOutputMutations } from '@/app/document/mutation-reservation';
import { changeLanguage, i18next, initI18n } from '@/app/i18n';
import { canCreateNewPdf, newBlank, openFile } from '@/app/hooks/useFileActions';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore } from '@/app/stores/viewStore';
import { copyReadingPosition, flushReadingPositions } from '@/app/view/reading-position';
import { installXfaWarningSession } from '@/app/forms/xfa-session';
import { createCjkPreferences, installCjkPreferences } from '@/app/preferences/cjk-region';
import { currentDocumentBytes, editorStore } from '@/app/editor/editorSession';
import { configurePdfium, getPdfium } from '@/engine/pdfium/module';
import { createBlankDocument } from '@/engine/pdfium/create';
import {
  setFallbackFontSource,
  setRareHanFontSource,
  setRegionalFontSource,
  type CjkRegion,
} from '@/engine/text/config';
import { REGIONAL_FONTS, loadRegionalFont } from '@/engine/fonts/fallback';
import { registerBundledFont } from '@/engine/text/util/localFonts';
import { getPlatform, setPlatform } from '@/platform';
import { gladofficePlatform } from './platform';
import { fontUrls } from './fonts';
import { fontCache } from './font-cache';
import '@gladoffice/ui/tokens.css';
import '@/app/styles.css';
import './theme.css';

export type Theme = 'light' | 'dark';

/** The optional live-switch methods of the editor contract (docs/spec/architecture.md). */
export interface PdfEditorHandle extends EditorHandle {
  setLang(lang: Lang): Promise<void>;
  setTheme(theme: Theme): void;
}

function configureEngine(): void {
  configurePdfium({ wasmUrl: new URL(pdfiumWasmUrl, document.baseURI).href });
  // Warm the engine while the UI boots.
  void getPdfium().catch(() => {});
  setFallbackFontSource({ url: fontUrls.latin });
  for (const region of Object.keys(REGIONAL_FONTS) as CjkRegion[]) {
    const font = REGIONAL_FONTS[region];
    setRegionalFontSource(region, { url: fontUrls[region], sha256: font.sha256, cache: fontCache });
    registerBundledFont(font.family, async () => (await loadRegionalFont(region))?.bytes ?? null);
  }
  setRareHanFontSource({
    url: fontUrls.rareHan,
    cache: fontCache,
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
  let disposed = false;
  const cancelled = () => new DOMException('The save was cancelled.', 'AbortError');
  const identity = { id: context.file?.id ?? crypto.randomUUID(), name: context.file?.name };
  useViewStore.getState().setReadingKey(identity.id);
  const platform = gladofficePlatform(context.platform, {
    openNew: context.openNew,
    exportFile: context.exportFile,
    isCurrent: () => !disposed && getPlatform() === platform,
  });
  setPlatform(platform);
  configureEngine();
  let lang: Lang = isLang(context.lang) ? context.lang : 'en';
  const cjkPreferences = createCjkPreferences(lang);
  const releaseCjkPreferences = installCjkPreferences(cjkPreferences);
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

  const onNewShortcut = (event: KeyboardEvent) => {
    if (
      disposed ||
      event.defaultPrevented ||
      event.altKey ||
      event.shiftKey ||
      !(event.ctrlKey || event.metaKey) ||
      event.key.toLowerCase() !== 'n' ||
      !canCreateNewPdf()
    )
      return;
    event.preventDefault();
    void newBlank();
  };
  window.addEventListener('keydown', onNewShortcut);

  const revisionToken = () => {
    const state = useDocumentStore.getState();
    const editor = editorStore.getState();
    return `${state.revision}:${state.pageRevisions.join(',')}:${editor.pages.map((page) => page.revision).join(',')}:${editor.dirty}`;
  };
  const snapshot = () => {
    const state = useDocumentStore.getState();
    const live =
      !disposed && getPlatform() === platform && !state.loading && !state.doc?.isDisposed;
    return {
      document: state.loading ? null : state.doc,
      documentKey: state.sourceGeneration,
      revision: revisionToken(),
      canSave: live && ((!!state.doc && !!state.file) || (!state.doc && !!context.file)),
      willRewrite:
        !!state.doc &&
        (state.dirty ||
          !state.synced ||
          (editorStore.document?.hostDocument === state.doc && editorStore.getState().dirty)),
    };
  };
  const warning = installXfaWarningSession(snapshot);
  warning.sync();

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
    warning.sync();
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
    warning.sync();
    const pages = state.pages.map((page) => page.revision).join();
    if (state.dirty && pages !== editorPages) changed();
    editorPages = pages;
  });

  let userSaveGeneration = 0;
  let lastSaved:
    | {
        bytes: Uint8Array;
        changes: number;
        sourceGeneration: number;
        document: ReturnType<typeof useDocumentStore.getState>['doc'];
        generation: number;
      }
    | undefined;
  const sameBytes = (a: Uint8Array, b: Uint8Array) =>
    a.length === b.length && a.every((byte, index) => byte === b[index]);
  const onSaveComplete = (event: Event) => {
    const detail = (event as CustomEvent<{ file?: OfficeFile; clean?: boolean }>).detail;
    const file = detail?.file;
    const receipt = lastSaved;
    const state = useDocumentStore.getState();
    if (
      disposed ||
      getPlatform() !== platform ||
      !receipt ||
      !file ||
      typeof file.id !== 'string' ||
      !file.id ||
      typeof file.name !== 'string' ||
      !(file.bytes instanceof Uint8Array) ||
      !sameBytes(file.bytes, receipt.bytes) ||
      state.loading ||
      state.sourceGeneration !== receipt.sourceGeneration ||
      receipt.generation !== userSaveGeneration
    )
      return;
    lastSaved = undefined;
    flushReadingPositions();
    if (identity.id !== file.id) {
      copyReadingPosition(identity.id, file.id);
      identity.id = file.id;
      useViewStore.getState().setReadingKey(file.id);
    }
    identity.name = file.name;
    if (!state.file) {
      context.onTitle(file.name);
      return;
    }
    state.setFile({ ...state.file, name: file.name });
    if (!detail.clean || receipt.changes !== changes || state.doc !== receipt.document) return;
    // The asynchronous reopen validates again immediately before installation.
    void state
      .replaceBytes(receipt.bytes, undefined, () => {
        if (
          disposed ||
          getPlatform() !== platform ||
          changes !== receipt.changes ||
          userSaveGeneration !== receipt.generation
        )
          throw cancelled();
        adopting = true;
      })
      .then((installed) => {
        if (
          !installed ||
          disposed ||
          useDocumentStore.getState().doc !== installed ||
          changes !== receipt.changes
        )
          return;
        const now = useDocumentStore.getState();
        now.setFile({ name: file.name, bytes: receipt.bytes });
        now.setDirty(false);
      })
      .catch(() => {
        // The external save succeeded; stale local adoption must preserve current edits.
      })
      .finally(() => {
        adopting = false;
      });
  };
  window.addEventListener('gladoffice-save-complete', onSaveComplete);

  const agent = context.agentSessionId
    ? createPdfAgentSurface({
        sessionId: context.agentSessionId,
        ...(context.agentHost ? { host: context.agentHost } : {}),
      })
    : undefined;

  const entry =
    agent && context.agentSessionId
      ? installPdfAgentEntry({
          surface: agent,
          sessionId: context.agentSessionId,
          ...(context.agentHost ? { host: context.agentHost } : {}),
        })
      : undefined;
  const reservations = new Set<EditorOutputReservation>();
  const initialInert = container.inert === true;
  const updateInert = () => {
    if (!disposed && getPlatform() === platform)
      container.inert = initialInert || pdfMutationGate.reserved;
  };
  const stopReservationView = pdfMutationGate.subscribe(updateInert);
  updateInert();

  return {
    ...(agent ? { agent: entry?.surface ?? agent } : {}),
    releaseAgentSelection(selectionId: string) {
      if (!disposed) agent?.releaseSelection(selectionId);
    },
    async reserveAgentOutput() {
      if (disposed || getPlatform() !== platform)
        return {
          ok: false as const,
          code: 'disposed' as const,
          message: 'The PDF mount is closed',
        };
      const reserved = await reservePdfOutputMutations();
      if (!reserved.ok) return reserved;
      if (disposed || getPlatform() !== platform) {
        reserved.value.release();
        return {
          ok: false as const,
          code: 'disposed' as const,
          message: 'The PDF mount was replaced',
        };
      }
      const owned = {
        release() {
          reservations.delete(owned);
          reserved.value.release();
        },
      };
      reservations.add(owned);
      return { ok: true as const, value: owned };
    },
    async save(options) {
      const lease = pdfMutationGate.enter();
      try {
        const before = useDocumentStore.getState();
        const background = options?.background === true;
        const generation = background ? userSaveGeneration : ++userSaveGeneration;
        if (disposed || getPlatform() !== platform || before.loading || before.doc?.isDisposed)
          throw cancelled();
        if (before.doc && !(await warning.beforeSave(background ? 'recovery' : 'user')))
          throw cancelled();
        let target = useDocumentStore.getState();
        if (
          disposed ||
          target.loading ||
          target.doc !== before.doc ||
          target.sourceGeneration !== before.sourceGeneration ||
          (!background && generation !== userSaveGeneration)
        )
          throw cancelled();
        for (let attempt = 1; ; attempt++) {
          const revision = revisionToken();
          const startedChanges = changes;
          // Unopened password/error cases preserve their exact original bytes.
          const bytes = target.doc
            ? await currentDocumentBytes()
            : context.file
              ? context.file.bytes.slice()
              : await createBlankDocument();
          const current = useDocumentStore.getState();
          if (
            disposed ||
            getPlatform() !== platform ||
            current.loading ||
            current.sourceGeneration !== target.sourceGeneration ||
            current.doc?.isDisposed ||
            (!background && generation !== userSaveGeneration)
          )
            throw cancelled();
          if (
            current.doc !== target.doc ||
            revisionToken() !== revision ||
            changes !== startedChanges
          ) {
            // An edit landed while serializing: try once more, then report a failure
            // (the shell ignores an AbortError, so a user save would vanish silently).
            if (attempt < 2) {
              target = current;
              continue;
            }
            if (background) throw cancelled();
            throw new Error(i18next.t('app.saveFailed'));
          }
          if (!bytes) throw new Error(i18next.t('app.saveFailed'));
          if (!background)
            lastSaved = {
              bytes: bytes.slice(),
              changes,
              sourceGeneration: current.sourceGeneration,
              document: current.doc,
              generation,
            };
          return {
            id: identity.id,
            name: target.file?.name ?? identity.name ?? 'Untitled.pdf',
            bytes: bytes.slice(),
            mimeType: 'application/pdf',
            lastModified: Date.now(),
          };
        }
      } finally {
        lease.release();
      }
    },
    focus() {
      container
        .querySelector<HTMLElement>('[data-testid="page-stage"]')
        ?.focus({ preventScroll: true });
    },
    async setLang(next) {
      // No early return for the current language: it must supersede a pending switch.
      if (disposed || !isLang(next)) return;
      if (!(await changeLanguage(next)) || disposed) return;
      lang = next;
      cjkPreferences.setLanguage(next);
      document.documentElement.lang = htmlLang(next);
      document.documentElement.dir = htmlDir(next);
    },
    setTheme: applyTheme,
    dispose() {
      if (disposed) return;
      entry?.dispose();
      agent?.dispose();
      stopReservationView();
      for (const reservation of reservations) reservation.release();
      container.inert = initialInert;
      flushReadingPositions();
      disposed = true;
      userSaveGeneration++;
      lastSaved = undefined;
      warning.dispose();
      window.removeEventListener('keydown', onNewShortcut);
      window.removeEventListener('gladoffice-save-complete', onSaveComplete);
      stopDocument();
      stopEditor();
      root.unmount();
      releaseCjkPreferences();
      if (getPlatform() === platform) {
        useDocumentStore.getState().close();
        useViewStore.getState().setReadingKey(null);
      }
    },
  };
}
