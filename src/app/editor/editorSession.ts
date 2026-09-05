/**
 * App-level glue for edit mode: one `EditorStore` for the app, attached to
 * the viewer's `PdfDocument` on demand, kept in sync with the document store
 * (page re-renders, dirty flag) and detached when the document goes away.
 */
import { EditorStore } from '@/engine/text/store/EditorStore';
import { attachEditor, prepareBytes, readPage, serialize } from '@/engine/text/session';
import type { PageSnapshot } from '@/engine/text/types';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore } from '@/app/stores/viewStore';
import { isSigned, saveDocument } from '@/app/document/saveDocument';

export const editorStore = new EditorStore();

let attaching: Promise<void> | null = null;
let lastPages: PageSnapshot[] = [];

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
  if (attaching) return attaching;
  attaching = (async () => {
    const st = useDocumentStore.getState();
    if (!st.doc || !st.file) return;
    if (isEditorAttached()) return;
    // Load-time repairs rewrite the file; a signed document must stay byte-identical.
    const prepared = isSigned(st.doc) ? st.file.bytes : await prepareBytes(st.file.bytes);
    if (prepared !== st.file.bytes) {
      await st.replaceBytes(prepared);
    }
    const pdf = useDocumentStore.getState().doc;
    if (!pdf) return;
    lastPages = [];
    // `attachEditor` publishes pages synchronously and React may run the
    // overlays' effects before this function resumes; `isEditorAttached()`
    // derives from the editor document itself, so those effects already see
    // the attachment.
    await attachEditor(pdf, prepared, editorStore);
    lastPages = editorStore.getState().pages;
  })().finally(() => {
    attaching = null;
  });
  return attaching;
}

export function detachEditor(): void {
  if (editorStore.document) editorStore.clearDocument();
  lastPages = [];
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
  if (!isEditorAttached()) return;
  const doc = editorStore.document;
  if (!doc) return;
  if (doc.page(pageIndex).loaded) return;
  try {
    readPage(editorStore, pageIndex);
  } catch (e) {
    console.error('page read failed', e);
  }
}

/** Serialise the current document through the editor when it is attached. */
export async function currentDocumentBytes(): Promise<Uint8Array | null> {
  const st = useDocumentStore.getState();
  if (!st.doc || !st.file) return null;
  if (isEditorAttached() && editorStore.document) {
    return serialize(editorStore.document);
  }
  // Every operation stores its own serialisation, so unchanged bytes are
  // handed back as they are (a re-serialisation would break signatures).
  if (st.synced) return st.file.bytes;
  return saveDocument(st.doc);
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
