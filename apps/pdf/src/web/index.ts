// SPDX-License-Identifier: Apache-2.0
/**
 * The PDF editor as a GladOffice editor island. The shell loads this module in
 * its same-origin editor frame and calls mountEditor once per tab: one
 * document per frame, while the shell owns tabs, files, language and theme.
 */
import { letterKey } from '@gladoffice/ui/letter-key';
import { showToast } from '@gladoffice/ui/toast-bus';
import { mount, unmount } from 'svelte';
import type { EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform';
import { AgentSurfaceError } from '@gladoffice/platform/agent-surface';
import { sameBytes } from '@gladoffice/platform/same-bytes';
import { htmlDir, htmlLang, isLang, type Lang } from '@gladoffice/i18n';
import pdfiumWasmUrl from '@embedpdf/pdfium/pdfium.wasm?url';
import App from '@/app/App.svelte';
import { createPdfAgentSurface } from '@/app/ai/agent-surface';
import { installPdfAgentEntry } from '@/app/components/ai/pdf-agent-entry';
import { changeLanguage, initI18n, t } from '@/app/i18n.svelte';
import { canCreateNewPdf, newBlank, openFile } from '@/app/hooks/fileActions';
import { addFilesActions } from '@/app/add-files/actions';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { uiStore } from '@/app/stores/uiStore';
import { copyReadingPosition, flushReadingPositions } from '@/app/view/reading-position';
import { installXfaWarningSession } from '@/app/forms/xfa-session';
import { settleFieldCommits } from '@/app/forms/formActions';
import { createCjkPreferences, installCjkPreferences } from '@/app/preferences/cjk-region';
import { currentDocumentBytes, editorStore, isEditorAttached } from '@/app/editor/editorSession';
import { isSigned } from '@/app/document/saveDocument';
import { isFocusInContentEditable } from '@/engine/text/util/dom';
import { redoEditorOp, settleRestores, undoEditorOp } from '@/app/document/runDocumentOp';
import { configurePdfium, getPdfium } from '@/engine/pdfium/module';
import { createBlankDocument } from '@/engine/pdfium/create';
import { getPlatform, setPlatform } from '@/platform';
import { gladofficePlatform } from './platform';
import { exportPdfAs } from './control-export';
import { PDF_EXPORT_FORMATS } from './export-formats';
import { configureFonts } from './fonts';
import { fontCache } from './font-cache';
import { installScreenTips } from '@gladoffice/ui/screentip';
import { yieldToMain } from '@gladoffice/platform/yield-to-main';
import '@gladoffice/ui/screentip.css';
import '@gladoffice/ui/tokens.css';
import '@/app/styles.css';
import './theme.css';
import { linkHost } from '@/app/editor/link-host';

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
  configureFonts(fontCache);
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
  viewStore.getState().setReadingKey(identity.id);
  const platform = gladofficePlatform(context.platform, {
    openNew: context.openNew,
    exportFile: context.exportFile,
    convertToPdf: context.convertToPdf,
    isCurrent: () => !disposed && getPlatform() === platform,
  });
  setPlatform(platform);
  // the shell's linked tabs (docs/spec/image-editor.md, Linked tab)
  linkHost.openLinked = context.openLinked;
  // the shell's image and SVG libraries for Insert image (docs/spec/pdf-image-tools.md)
  linkHost.openLibrary = context.openLibrary?.bind(context);
  configureEngine();
  const lang: Lang = isLang(context.lang) ? context.lang : 'en';
  const cjkPreferences = createCjkPreferences(lang);
  const releaseCjkPreferences = installCjkPreferences(cjkPreferences);
  await initI18n(lang);

  const releaseScreenTips = installScreenTips();
  documentStore.setState({ loading: true });
  const root = mount(App, { target: container });
  // Give the fixed workspace chrome its own task before document initialization.
  await yieldToMain();
  let made: { name: string; bytes: Uint8Array } | null = null;
  if (context.file) {
    context.onTitle(context.file.name);
    await openFile({ name: context.file.name, bytes: context.file.bytes.slice() });
  } else {
    // Files dropped on Home's PDF card make the new PDF; otherwise a blank page (PDF-030)
    const sources = context.sources;
    made = sources?.length ? await addFilesActions.fromFiles(sources) : null;
    if (made) context.onTitle(made.name);
    await openFile(made ?? { name: t('app.untitled'), bytes: await createBlankDocument() });
  }

  const onNewShortcut = (event: KeyboardEvent) => {
    if (
      disposed ||
      event.defaultPrevented ||
      event.altKey ||
      event.shiftKey ||
      !(event.ctrlKey || event.metaKey) ||
      letterKey(event) !== 'n' ||
      !canCreateNewPdf()
    )
      return;
    event.preventDefault();
    void newBlank();
  };
  window.addEventListener('keydown', onNewShortcut);

  const revisionToken = () => {
    const state = documentStore.getState();
    const editor = editorStore.getState();
    return `${state.revision}:${state.pageRevisions.join(',')}:${editor.pages.map((page) => page.revision).join(',')}:${editor.dirty}`;
  };
  // a recovery copy is already rewritten, though nothing in it is dirty (pdf-xfa-warning.md)
  let openedUnsaved = !!context.file && !!context.unsaved;
  const snapshot = () => {
    const state = documentStore.getState();
    const live =
      !disposed && getPlatform() === platform && !state.loading && !state.doc?.isDisposed;
    return {
      document: state.loading ? null : state.doc,
      documentKey: state.sourceGeneration,
      revision: revisionToken(),
      canSave: live && ((!!state.doc && !!state.file) || (!state.doc && !!context.file)),
      willRewrite:
        !!state.doc &&
        (openedUnsaved ||
          state.dirty ||
          !state.synced ||
          (editorStore.document?.hostDocument === state.doc && editorStore.getState().dirty)),
    };
  };
  const warning = installXfaWarningSession(snapshot);
  warning.sync();

  // `changes` is the document's revision for the shell (docs/spec/shell.md, Save state)
  let adopting = false;
  let changes = 0;
  const changed = () => {
    if (adopting) return;
    changes++;
    if (context.onEdit) context.onEdit(changes);
    else context.onDirty(true);
  };
  const stopDocument = documentStore.subscribe((state, previous) => {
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
  // a PDF made from dropped files exists nowhere yet: it is unsaved, so closing it asks to
  // save and quick access's Save is enabled (docs/spec/shell.md, Quick access)
  if (made) documentStore.getState().setDirty(true);
  let editorPages = '';
  const stopEditor = editorStore.subscribe((state) => {
    warning.sync();
    const pages = state.pages.map((page) => page.revision).join();
    if (state.dirty && pages !== editorPages) changed();
    editorPages = pages;
  });

  // a page operation or a conversion; the wait for a text font is no work closing would stop
  const stopBusy = uiStore.subscribe(({ busy }, previous) => {
    if (busy !== previous.busy)
      context.onBusy?.(busy && busy !== 'textFonts' ? t('status.working') : null);
  });

  let userSaveGeneration = 0;
  let lastSaved:
    | {
        bytes: Uint8Array;
        changes: number;
        sourceGeneration: number;
        document: ReturnType<typeof documentStore.getState>['doc'];
        generation: number;
      }
    | undefined;
  const onSaveComplete = (event: Event) => {
    const detail = (event as CustomEvent<{ file?: OfficeFile; clean?: boolean }>).detail;
    const file = detail?.file;
    const receipt = lastSaved;
    const state = documentStore.getState();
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
    openedUnsaved = false;
    flushReadingPositions();
    if (identity.id !== file.id) {
      copyReadingPosition(identity.id, file.id);
      identity.id = file.id;
      viewStore.getState().setReadingKey(file.id);
    }
    identity.name = file.name;
    if (!state.file) {
      context.onTitle(file.name);
      return;
    }
    state.setFile({ ...state.file, name: file.name });
    if (!detail.clean || receipt.changes !== changes || state.doc !== receipt.document) return;
    // An unsigned document stays open as it is, so its text and image edits keep their
    // Undo across the save (docs/spec/pdf-parity-plan.md, Acceptance ‡).
    if (state.doc && isEditorAttached() && !isSigned(state.doc)) {
      editorStore.markSaved();
      documentStore.getState().markSaved({ name: file.name, bytes: receipt.bytes });
      return;
    }
    // A signed one adopts its incremental update, which restarts the editor history.
    const dropsEditorHistory = isEditorAttached() && editorStore.history.canUndo;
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
          documentStore.getState().doc !== installed ||
          changes !== receipt.changes
        )
          return;
        const now = documentStore.getState();
        now.setFile({ name: file.name, bytes: receipt.bytes });
        now.setDirty(false);
        const notices = [
          ...(dropsEditorHistory ? [t('app.signedSaveUndo')] : []),
          ...(state.dirty ? [t('app.signedSaveKeeps')] : []),
        ];
        if (notices.length) showToast(notices.join(' '), 'info');
      })
      .catch(() => {
        // The external save succeeded; stale local adoption must preserve current edits.
      })
      .finally(() => {
        adopting = false;
      });
  };
  window.addEventListener('gladoffice-save-complete', onSaveComplete);

  const openNew = context.openNew;
  const agent = context.agentSessionId
    ? createPdfAgentSurface({
        // behind the PDF, whose dock holds the conversation
        ...(openNew
          ? { openOutput: (file: OfficeFile) => openNew(file, { background: true }) }
          : {}),
        ...(context.agentHost?.readAttachment
          ? { readAttachment: context.agentHost.readAttachment.bind(context.agentHost) }
          : {}),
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

  return {
    ...(agent ? { agent } : {}),
    releaseAgentSelection(selectionId: string) {
      if (!disposed) agent?.releaseSelection(selectionId);
    },
    setAi(available: boolean) {
      if (!disposed) entry?.setAvailable(available);
    },
    // a library picture or SVG asset for Insert image: on the current page, rasterised as
    // an uploaded image is (docs/spec/pdf-image-tools.md, Insert image; libraries.md, 5)
    async insertLibraryItem(item) {
      if (disposed || (item.library !== 'pictures' && item.library !== 'svg-assets')) return false;
      const { file } = item;
      const { editActions } = await import('@/app/editor/edit-actions');
      // decoded, then the edit session (a PDF on its Home ribbon), then the step the shell
      // runs while the file is writable; false when the PDF cannot take it (permissions, no
      // document, an undecodable picture): the shell opens it as a new file (libraries.md, 3)
      const step =
        !disposed &&
        (await editActions().insertLibraryImage(
          new File([file.bytes.slice()], file.name, { type: file.mimeType }),
        ));
      return step && Object.assign(() => !disposed && step(), { cancel: () => step.cancel?.() });
    },
    async save(options) {
      const background = options?.background === true;
      const generation = background ? userSaveGeneration : ++userSaveGeneration;
      const opened = documentStore.getState().sourceGeneration;
      if (!background) {
        // The shell takes Ctrl+S before the editor's own handler: end the text edit in
        // progress first, as that handler does, so what the edit commits on blur is saved.
        if (isFocusInContentEditable()) (document.activeElement as HTMLElement | null)?.blur();
        // an Undo pressed before the save is in the saved file
        const restored = settleRestores();
        if (restored) await restored;
        // A form field commits on blur through the async document pipeline, which
        // replaces the document; save what it leaves.
        const settled = settleFieldCommits();
        if (settled !== true && !(await settled)) throw cancelled();
      }
      const before = documentStore.getState();
      if (
        disposed ||
        getPlatform() !== platform ||
        before.loading ||
        before.doc?.isDisposed ||
        before.sourceGeneration !== opened ||
        (!background && generation !== userSaveGeneration)
      )
        throw cancelled();
      if (before.doc && !(await warning.beforeSave(background ? 'recovery' : 'user')))
        throw cancelled();
      let target = documentStore.getState();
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
        const current = documentStore.getState();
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
          throw new Error(t('app.saveFailed'));
        }
        if (!bytes) throw new Error(t('app.saveFailed'));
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
          // read with the revision token before the bytes were awaited, and unchanged since
          rev: startedChanges,
        };
      }
    },
    // the fonts Save As names as replaced (docs/spec/font-embedding.md, 10)
    fontEmbedding: () =>
      import('@/app/convert/replacedFonts').then(({ pdfFontState }) =>
        pdfFontState(editorStore.getState().pages),
      ),
    // Version history's Compare with current (docs/spec/version-history.md): the Compare
    // dialog with the version chosen in place of a picked file
    compareExtensions: () => ['pdf'],
    compareWith(file) {
      if (disposed || getPlatform() !== platform) return;
      uiStore.getState().openDialog('compare', { file: { name: file.name, bytes: file.bytes } });
    },
    // the workspace control's history and navigation (docs/spec/agent-rpc.md): the same
    // Undo and Redo as the toolbar's
    undo: () => (disposed ? false : undoEditorOp()),
    redo: () => (disposed ? false : redoEditorOp()),
    // the Convert tab's exports, handed back instead of saved
    exportFormats: () =>
      PDF_EXPORT_FORMATS.map((format) => ({ ...format, extensions: [...format.extensions] })),
    async exportAs(format, options) {
      if (disposed || getPlatform() !== platform)
        throw new AgentSurfaceError('disposed', 'The PDF was closed.');
      return exportPdfAs(format, options);
    },
    navigate(target) {
      const pages = documentStore.getState().pages.length;
      if (disposed || target.page === undefined || target.page > pages) return false;
      viewStore.getState().goToPage(target.page - 1);
      return true;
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
      cjkPreferences.setLanguage(next);
      document.documentElement.lang = htmlLang(next);
      document.documentElement.dir = htmlDir(next);
    },
    setTheme: applyTheme,
    dispose() {
      if (linkHost.openLinked === context.openLinked) linkHost.openLinked = undefined;
      if (disposed) return;
      entry?.dispose();
      agent?.dispose();
      flushReadingPositions();
      disposed = true;
      userSaveGeneration++;
      lastSaved = undefined;
      warning.dispose();
      window.removeEventListener('keydown', onNewShortcut);
      window.removeEventListener('gladoffice-save-complete', onSaveComplete);
      stopDocument();
      stopEditor();
      stopBusy();
      void unmount(root);
      releaseScreenTips();
      releaseCjkPreferences();
      if (getPlatform() === platform) {
        documentStore.getState().close();
        viewStore.getState().setReadingKey(null);
      }
    },
  };
}
