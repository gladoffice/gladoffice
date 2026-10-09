/**
 * The one pipeline for page-level operations: snapshot the current bytes for
 * undo, apply the operation, serialise, and swap the document in the viewer.
 * Works whether or not the editor is attached (its edits are flushed first).
 */
import { t } from 'i18next';
import { PdfDocument } from '@/engine/pdfium/document';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { useUiStore } from '@/app/stores/uiStore';
import { currentDocumentBytes } from '@/app/editor/editorSession';
import { saveDocument } from './saveDocument';

let running = false;

/** Thrown by an operation to abandon it quietly (nothing changes, no error dialog). */
export class DocumentOpCancelled extends Error {
  constructor() {
    super('cancelled');
    this.name = 'DocumentOpCancelled';
  }
}

export interface DocumentOpOptions {
  /** Custom serialisation (e.g. dropping encryption). */
  save?: (doc: PdfDocument) => Uint8Array;
  /** Password to reopen the result with: undefined keeps the current one, null clears it. */
  password?: string | null;
}

async function withBusy<T>(label: string, fn: () => Promise<T>): Promise<T> {
  useUiStore.getState().setBusy(label);
  try {
    return await fn();
  } finally {
    useUiStore.getState().setBusy(null);
  }
}

/** Apply `op` to the open document and commit the result. */
export async function runDocumentOp(
  label: string,
  op: (doc: PdfDocument) => void | Promise<void>,
  opts: DocumentOpOptions = {},
): Promise<boolean> {
  if (running) return false;
  running = true;
  try {
    return await withBusy(label, async () => {
      const st = useDocumentStore.getState();
      if (!st.doc || !st.file) return false;
      const before = await currentDocumentBytes();
      if (!before) return false;
      const current = useDocumentStore.getState();
      if (!current.doc) return false;
      const doc = await PdfDocument.open(before, current.password);
      let after: Uint8Array;
      try {
        await op(doc);
        after = opts.save ? opts.save(doc) : saveDocument(doc);
      } finally {
        doc.dispose();
      }
      if (useDocumentStore.getState().doc !== current.doc) return false;
      await useDocumentStore.getState().replaceBytes(after, opts.password);
      useHistoryStore.getState().push(label, before);
      useDocumentStore.getState().setDirty(true);
      return true;
    });
  } catch (e) {
    if (!(e instanceof DocumentOpCancelled))
      useUiStore
        .getState()
        .showError(t('dialogs.error.title'), e instanceof Error ? e.message : String(e));
    return false;
  } finally {
    running = false;
  }
}

/** Apply a bytes → bytes transformation (e.g. page reorder) and commit. */
export async function runBytesOp(
  label: string,
  op: (bytes: Uint8Array) => Promise<Uint8Array>,
): Promise<boolean> {
  if (running) return false;
  running = true;
  try {
    return await withBusy(label, async () => {
      const st = useDocumentStore.getState();
      if (!st.doc || !st.file) return false;
      const before = await currentDocumentBytes();
      if (!before) return false;
      const current = useDocumentStore.getState().doc;
      const after = await op(before);
      if (after === before) return true;
      if (useDocumentStore.getState().doc !== current) return false;
      await useDocumentStore.getState().replaceBytes(after);
      useHistoryStore.getState().push(label, before);
      useDocumentStore.getState().setDirty(true);
      return true;
    });
  } catch (e) {
    useUiStore
      .getState()
      .showError(t('dialogs.error.title'), e instanceof Error ? e.message : String(e));
    return false;
  } finally {
    running = false;
  }
}

export async function undoDocumentOp(): Promise<boolean> {
  const current = await currentDocumentBytes();
  if (!current) return false;
  const snap = useHistoryStore.getState().popUndo(current);
  if (!snap) return false;
  await useDocumentStore.getState().replaceBytes(snap.bytes);
  useDocumentStore.getState().setDirty(true);
  return true;
}

export async function redoDocumentOp(): Promise<boolean> {
  const current = await currentDocumentBytes();
  if (!current) return false;
  const snap = useHistoryStore.getState().popRedo(current);
  if (!snap) return false;
  await useDocumentStore.getState().replaceBytes(snap.bytes);
  useDocumentStore.getState().setDirty(true);
  return true;
}

/** Read-only computation over the current document (editor changes flushed first). */
export async function readDocument<T>(
  label: string,
  fn: (doc: PdfDocument) => Promise<T> | T,
): Promise<T | null> {
  return withBusy(label, async () => {
    const st = useDocumentStore.getState();
    if (!st.doc) return null;
    await currentDocumentBytes();
    const doc = useDocumentStore.getState().doc;
    return doc ? fn(doc) : null;
  });
}
