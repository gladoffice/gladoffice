// SPDX-License-Identifier: Apache-2.0
/**
 * The one pipeline for page-level operations: snapshot the current bytes for
 * undo, apply the operation, serialise, and swap the document in the viewer.
 * Works whether or not the editor is attached (its edits are flushed first).
 */
import { pdfMutationGate } from '@/app/document/mutation-reservation';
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

/** A mutation committed, but its acknowledgement failed. Never retry as an unchanged edit. */
export class DocumentOpCommittedError extends Error {
  constructor() {
    super('The document changed, but its acknowledgement could not be recorded');
    this.name = 'DocumentOpCommittedError';
  }
}

export interface DocumentOpCommit {
  document: PdfDocument;
  before: Uint8Array;
  after: Uint8Array;
}

export interface DocumentOpGuard {
  /** Recheck the captured target, cancellation and current permission before commit. */
  assertCurrent?: () => void;
  /** Synchronous acknowledgement after the bytes, history and dirty state are installed. */
  onCommitted?: (commit: DocumentOpCommit) => void;
}

export interface DocumentOpOptions extends DocumentOpGuard {
  /** Custom serialisation (e.g. dropping encryption). */
  save?: (doc: PdfDocument) => Uint8Array;
  /** Password to reopen the result with: undefined keeps the current one, null clears it. */
  password?: string | null;
}

function captureDocumentOp(guard: DocumentOpGuard): () => void {
  const { doc, sourceGeneration } = useDocumentStore.getState();
  return () => {
    const current = useDocumentStore.getState();
    if (
      !doc ||
      doc.isDisposed ||
      current.doc !== doc ||
      current.sourceGeneration !== sourceGeneration
    )
      throw new DocumentOpCancelled();
    guard.assertCurrent?.();
  };
}

async function withBusy<T>(label: string, fn: () => Promise<T>): Promise<T> {
  useUiStore.getState().setBusy(label);
  try {
    return await fn();
  } finally {
    useUiStore.getState().setBusy(null);
  }
}

function acknowledgeCommit(
  label: string,
  before: Uint8Array,
  after: Uint8Array,
  document: PdfDocument,
  options: DocumentOpGuard,
  sourceGeneration: number,
): void {
  // Store subscribers run synchronously and can open/close a source during publication.
  // Check before each observable step so the old commit never dirties a new source.
  const assertAdopted = () => {
    const current = useDocumentStore.getState();
    if (
      current.doc !== document ||
      current.sourceGeneration !== sourceGeneration ||
      document.isDisposed
    )
      throw new DocumentOpCommittedError();
  };
  try {
    assertAdopted();
    useHistoryStore.getState().push(label, before);
    assertAdopted();
    useDocumentStore.getState().setDirty(true);
    assertAdopted();
    options.onCommitted?.({ document, before, after });
  } catch {
    throw new DocumentOpCommittedError();
  }
}

/** Apply `op` to the open document and commit the result. */
export async function runDocumentOp(
  label: string,
  op: (doc: PdfDocument) => void | Promise<void>,
  opts: DocumentOpOptions = {},
): Promise<boolean> {
  const mutationLease = pdfMutationGate.enter();
  try {
    if (running) return false;
    running = true;
    try {
      return await withBusy(label, async () => {
        const st = useDocumentStore.getState();
        if (!st.doc || !st.file) return false;
        const assertCurrent = captureDocumentOp(opts);
        assertCurrent();
        const before = await currentDocumentBytes();
        if (!before) return false;
        assertCurrent();
        const doc = await PdfDocument.open(before, st.password);
        let after: Uint8Array;
        try {
          assertCurrent();
          await op(doc);
          assertCurrent();
          after = opts.save ? opts.save(doc) : saveDocument(doc);
        } finally {
          doc.dispose();
        }
        assertCurrent();
        const committed = await useDocumentStore
          .getState()
          .replaceBytes(after, opts.password, assertCurrent, (document) => {
            acknowledgeCommit(label, before, after, document, opts, st.sourceGeneration);
          });
        const current = useDocumentStore.getState();
        if (
          !committed ||
          current.doc !== committed ||
          current.sourceGeneration !== st.sourceGeneration
        )
          return false;
        return true;
      });
    } catch (e) {
      if (e instanceof DocumentOpCommittedError) throw e;
      if (!(e instanceof DocumentOpCancelled))
        useUiStore
          .getState()
          .showError(t('dialogs.error.title'), e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      running = false;
    }
  } finally {
    mutationLease?.release();
  }
}

/** Apply a bytes → bytes transformation (e.g. page reorder) and commit. */
export async function runBytesOp(
  label: string,
  op: (bytes: Uint8Array) => Promise<Uint8Array>,
  opts: DocumentOpGuard = {},
): Promise<boolean> {
  const mutationLease = pdfMutationGate.enter();
  try {
    if (running) return false;
    running = true;
    try {
      return await withBusy(label, async () => {
        const st = useDocumentStore.getState();
        if (!st.doc || !st.file) return false;
        const assertCurrent = captureDocumentOp(opts);
        assertCurrent();
        const before = await currentDocumentBytes();
        if (!before) return false;
        assertCurrent();
        const after = await op(before);
        assertCurrent();
        if (after === before) return true;
        const committed = await useDocumentStore
          .getState()
          .replaceBytes(after, undefined, assertCurrent, (document) => {
            acknowledgeCommit(label, before, after, document, opts, st.sourceGeneration);
          });
        const current = useDocumentStore.getState();
        if (
          !committed ||
          current.doc !== committed ||
          current.sourceGeneration !== st.sourceGeneration
        )
          return false;
        return true;
      });
    } catch (e) {
      if (e instanceof DocumentOpCommittedError) throw e;
      if (!(e instanceof DocumentOpCancelled))
        useUiStore
          .getState()
          .showError(t('dialogs.error.title'), e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      running = false;
    }
  } finally {
    mutationLease?.release();
  }
}

/**
 * Restore the newest undo (or redo) snapshot. Ignored while an operation or the busy
 * overlay is running; history and dirty state change only once the bytes are installed.
 */
async function restoreSnapshot(direction: 'undo' | 'redo'): Promise<boolean> {
  const mutationLease = pdfMutationGate.enter();
  try {
    if (running || useUiStore.getState().busy) return false;
    running = true;
    try {
      const current = await currentDocumentBytes();
      if (!current) return false;
      const history = useHistoryStore.getState();
      const snap = (direction === 'undo' ? history.past : history.future).at(-1);
      if (!snap) return false;
      const installed = await useDocumentStore
        .getState()
        .replaceBytes(snap.bytes, undefined, undefined, () => {
          const store = useHistoryStore.getState();
          if (direction === 'undo') store.popUndo(current);
          else store.popRedo(current);
          useDocumentStore.getState().setDirty(true);
        });
      return installed !== null;
    } finally {
      running = false;
    }
  } finally {
    mutationLease?.release();
  }
}

export function undoDocumentOp(): Promise<boolean> {
  return restoreSnapshot('undo');
}

export function redoDocumentOp(): Promise<boolean> {
  return restoreSnapshot('redo');
}

/** Read-only computation over the current document (editor changes flushed first). */
export async function readDocument<T>(
  label: string,
  fn: (doc: PdfDocument) => Promise<T> | T,
): Promise<T | null> {
  return withBusy(label, async () => {
    const st = useDocumentStore.getState();
    const doc = st.doc;
    if (!doc || doc.isDisposed || st.loading) return null;
    const isCurrent = () => {
      const current = useDocumentStore.getState();
      return (
        current.doc === doc &&
        current.sourceGeneration === st.sourceGeneration &&
        !current.loading &&
        !doc.isDisposed &&
        current.revision === st.revision &&
        current.pageRevisions === st.pageRevisions
      );
    };
    try {
      const bytes = await currentDocumentBytes();
      if (!bytes || !isCurrent()) return null;
      const result = await fn(doc);
      return isCurrent() ? result : null;
    } catch (error) {
      // Disposal during an asynchronous encoder may throw from the old document.
      if (!isCurrent()) return null;
      throw error;
    }
  });
}
