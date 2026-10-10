/**
 * App-level glue for edit mode: one `EditorStore` for the app, attached to
 * the viewer's `PdfDocument` on demand, kept in sync with the document store
 * (page re-renders, dirty flag) and detached when the document goes away.
 */
import { pdfMutationGate } from '@/app/document/mutation-reservation';
import { EditorStore } from '@/engine/text/store/EditorStore';
import {
  attachEditor,
  prepareBytes,
  readPage,
  serialize,
  EditorAttachmentSuperseded,
} from '@/engine/text/session';
import type { PageSnapshot } from '@/engine/text/types';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore } from '@/app/stores/viewStore';
import { isSigned, saveDocument } from '@/app/document/saveDocument';
import { ensureFontsForText, fallbackFontFor, FallbackFontError } from '@/engine/fonts/fallback';
import { useUiStore } from '@/app/stores/uiStore';
import i18next from 'i18next';

export const editorStore = new EditorStore(pdfMutationGate);

let attaching: Promise<void> | null = null;
let attachingDocument: import('@/engine/pdfium/document').PdfDocument | null = null;
let attachingGeneration = -1;
let lastPages: PageSnapshot[] = [];
let pendingTextEdits: Promise<boolean> | null = null;

/** Keep PDF mutations synchronous, but wait for a missing font before touching any objects. */
export function withTextFonts(text: string, edit: () => void, supportedText = ''): void {
  const mutationLease = pdfMutationGate.enter();
  let pending = false;
  try {
    const doc = editorStore.document;
    if (!doc) return;
    const needsFont = [...text].some(
      (ch) => ch.codePointAt(0)! >= 128 && !supportedText.includes(ch),
    );
    if (
      !pendingTextEdits &&
      (!needsFont || [...text].every((ch) => /\s/u.test(ch) || fallbackFontFor(ch)))
    ) {
      edit();
      return;
    }
    const ui = useUiStore.getState();
    if (!pendingTextEdits) ui.setBusy('textFonts');
    const work = (async () => {
      if (pendingTextEdits) await pendingTextEdits;
      if (editorStore.document !== doc) return false;
      if (needsFont) await ensureFontsForText(text);
      if (editorStore.document !== doc) return false;
      edit();
      return true;
    })().catch((error: unknown) => {
      if (editorStore.document === doc)
        ui.showError(
          i18next.t('dialogs.error.title'),
          error instanceof FallbackFontError
            ? i18next.t(
                error.reason === 'download'
                  ? 'dialogs.error.fontDownload'
                  : 'dialogs.error.fontCoverage',
              )
            : error instanceof Error
              ? error.message
              : String(error),
        );
      return false;
    });
    pending = true;
    const tracked = work.finally(() => {
      mutationLease.release();
      if (pendingTextEdits === tracked) {
        pendingTextEdits = null;
        if (useUiStore.getState().busy === 'textFonts') ui.setBusy(null);
      }
    });
    pendingTextEdits = tracked;
  } finally {
    if (!pending) mutationLease.release();
  }
}

/** True when the editor is attached to the document currently open in the viewer. */
export function isEditorAttached(): boolean {
  const doc = useDocumentStore.getState().doc;
  const editorDoc = editorStore.document;
  return !!doc && !!editorDoc && editorDoc.hostDocument === doc;
}

export function isEditing(): boolean {
  const tool = useViewStore.getState().tool;
  return (tool === 'edit' || tool === 'addText') && isEditorAttached();
}

/** Attach the editor to the open document (running the load-time repairs first). */
export async function attachToCurrentDocument(): Promise<void> {
  const mutationLease = pdfMutationGate.enter();
  try {
    const st = useDocumentStore.getState();
    if (!st.doc || !st.file) return;
    if (attaching && attachingDocument === st.doc && attachingGeneration === st.sourceGeneration)
      return await attaching;
    let expected = st.doc;
    const isCurrent = () => {
      const now = useDocumentStore.getState();
      return (
        now.doc === expected &&
        now.sourceGeneration === st.sourceGeneration &&
        !now.loading &&
        !expected.isDisposed
      );
    };
    const work = (async () => {
      if (isEditorAttached()) return;
      // Repairs and native snapshot publication must never cross a source epoch.
      const prepared = isSigned(st.doc!) ? st.file!.bytes : await prepareBytes(st.file!.bytes);
      if (!isCurrent()) return;
      if (prepared !== st.file!.bytes) {
        const adopted = await st.replaceBytes(prepared, undefined, () => {
          if (!isCurrent()) throw new EditorAttachmentSuperseded();
        });
        if (!adopted) return;
        expected = adopted;
      }
      if (!isCurrent()) return;
      lastPages = [];
      try {
        await attachEditor(expected, prepared, editorStore, useDocumentStore.getState().dirty);
      } catch (error) {
        if (error instanceof EditorAttachmentSuperseded || !isCurrent()) return;
        throw error;
      }
      if (!isCurrent() || editorStore.document?.hostDocument !== expected) return;
      lastPages = editorStore.getState().pages;
    })().finally(() => {
      // A superseded loader cannot erase the successor's in-flight identity.
      if (attaching === work) {
        attaching = null;
        attachingDocument = null;
        attachingGeneration = -1;
      }
    });
    attaching = work;
    attachingDocument = st.doc;
    attachingGeneration = st.sourceGeneration;
    return await work;
  } finally {
    mutationLease.release();
  }
}

export function detachEditor(): void {
  const mutationLease = pdfMutationGate.enter();
  try {
    if (editorStore.document) editorStore.clearDocument();
    lastPages = [];
  } finally {
    mutationLease?.release();
  }
}

export async function enterEditMode(): Promise<void> {
  await attachToCurrentDocument();
  if (!isEditorAttached()) return;
  useViewStore.getState().setTool('edit');
  useViewStore.getState().setTab('edit');
}

export function exitEditMode(): void {
  editorStore.selection.clear();
  const view = useViewStore.getState();
  view.setTool('hand');
  if (view.tab === 'edit') view.setTab('home');
}

/** Make sure a page's runs are read (called when a page scrolls into view while editing). */
export function ensurePageRead(pageIndex: number): void {
  const mutationLease = pdfMutationGate.enter();
  try {
    if (!isEditorAttached()) return;
    const doc = editorStore.document;
    if (!doc) return;
    if (doc.page(pageIndex).loaded) return;
    try {
      readPage(editorStore, pageIndex);
    } catch (e) {
      console.error('page read failed', e);
    }
  } finally {
    mutationLease?.release();
  }
}

/** Serialise the current document through the editor when it is attached. */
export async function currentDocumentBytes(): Promise<Uint8Array | null> {
  const mutationLease = pdfMutationGate.enter();
  try {
    const expectedDocument = useDocumentStore.getState().doc;
    for (let pending = pendingTextEdits; pending; pending = pendingTextEdits) {
      if (!(await pending)) return null;
    }
    const st = useDocumentStore.getState();
    if (st.doc !== expectedDocument) return null;
    if (!st.doc || !st.file) return null;
    if (isEditorAttached() && editorStore.document) {
      return await serialize(editorStore.document);
    }
    // Every operation stores its own serialisation, so unchanged bytes are
    // handed back as they are (a re-serialisation would break signatures).
    if (st.synced) return st.file.bytes;
    return saveDocument(st.doc);
  } finally {
    mutationLease?.release();
  }
}

// --- synchronisation with the document store -------------------------------

// Page snapshots whose revision moved need a fresh bitmap; the editor's dirty
// bit is the document's dirty bit while it is attached.
editorStore.subscribe((state) => {
  const docStore = useDocumentStore.getState();
  if (!isEditorAttached()) return;
  const prev = lastPages;
  lastPages = state.pages;
  for (const page of state.pages) {
    const before = prev.find((p) => p.pageIndex === page.pageIndex);
    if (before && before.revision !== page.revision) {
      docStore.markPageChanged(page.pageIndex);
    }
  }
  if (docStore.dirty !== state.dirty) docStore.setDirty(state.dirty);
});

// The viewer replaced or closed its document: whatever the editor held is gone.
useDocumentStore.subscribe((state, previous) => {
  const editorDoc = editorStore.document;
  if (state.doc !== previous.doc && editorDoc && editorDoc.hostDocument !== state.doc) {
    detachEditor();
    const view = useViewStore.getState();
    if (state.doc && (view.tool === 'edit' || view.tool === 'addText')) {
      // Same file re-opened from saved bytes: keep the user in edit mode.
      void attachToCurrentDocument();
    } else if (!state.doc) {
      exitEditMode();
    }
  }
});
