// SPDX-License-Identifier: Apache-2.0
/**
 * The one pipeline for page-level operations: snapshot the current bytes for
 * undo, apply the operation, serialise, and swap the document in the viewer.
 * Works whether or not the editor is attached (its edits are flushed first).
 */
import { nextPaint } from '@gladoffice/platform/yield-to-main';
import { sameBytes } from '@gladoffice/platform/same-bytes';
import { t } from '@/app/i18n.svelte';
import { PdfDocument } from '@/engine/pdfium/document';
import { drawUndrawnText } from '@/engine/pdfium/undrawn-text';
import { DocumentOpRefused, type DocumentOpGuard } from './op-refused';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore, type Snapshot } from '@/app/stores/historyStore';
import { uiStore } from '@/app/stores/uiStore';
import {
  currentDocumentBytes,
  editorStore,
  isEditorAttached,
  redoneEditBytes,
  settleTextEdits,
  unrecordedEditBase,
} from '@/app/editor/editorSession';
import type { RawSave } from '@/engine/pdfdoc/finish-save';
import { finishedSave } from './finishedSave';
import {
  applyEdit,
  type EditArgs,
  type EditName,
  type OperationArgs,
  type OperationName,
} from './operations';
import { rawDocument } from './saveDocument';
import { blocked, takeTurn, typedCommit, typedIn } from './turns';
import { runOperation } from './workerOperation';
import { pdfEdits } from './edits';
import { errorMessage, isInputMistake } from '@/app/error-message';

export { blocked };

/** Thrown by an operation to abandon it quietly (nothing changes, no error dialog). */
export class DocumentOpCancelled extends Error {
  constructor() {
    super('cancelled');
    this.name = 'DocumentOpCancelled';
  }
}

/** The person edited the page meanwhile: a typed change is made again, any other is abandoned. */
class DocumentOpOvertaken extends DocumentOpCancelled {}

/** A mutation committed, but its acknowledgement failed. Never retry as an unchanged edit. */
export class DocumentOpCommittedError extends Error {
  constructor() {
    super('The document changed, but its acknowledgement could not be recorded');
    this.name = 'DocumentOpCommittedError';
  }
}

export type { DocumentOpGuard };

export interface DocumentOpOptions extends DocumentOpGuard {
  /** The commit of a typed text, run by `commitTyped`. */
  typing?: boolean;
  /** Custom serialisation (e.g. dropping encryption). */
  save?: (doc: PdfDocument) => RawSave;
  /** The operation has PDFium write pages anew. */
  writesPages?: boolean;
  /** Password to reopen the result with: undefined keeps the current one, null clears it. */
  password?: string | null;
  /** Whether to commit the result; false keeps the current bytes and commits nothing. */
  keep?: (before: Uint8Array, after: Uint8Array) => boolean;
}

function captureDocumentOp(guard: DocumentOpGuard): () => void {
  const { doc, sourceGeneration, revision, pageRevisions } = documentStore.getState();
  return () => {
    guard.assertCurrent?.();
    const current = documentStore.getState();
    if (
      !doc ||
      doc.isDisposed ||
      current.doc !== doc ||
      current.sourceGeneration !== sourceGeneration
    )
      throw new DocumentOpCancelled();
    if (current.revision !== revision || current.pageRevisions !== pageRevisions)
      throw new DocumentOpOvertaken();
  };
}

async function withBusy<T>(label: string, fn: () => Promise<T>): Promise<T> {
  uiStore.getState().setBusy(label);
  try {
    return await fn();
  } finally {
    uiStore.getState().setBusy(null);
  }
}

/** A label without a place ("compress") names nothing the AI could go by. */
const placeOf = (label: string, undone = '') => (label.includes(': ') ? undone + label : null);
const byPerson = (write: () => void) => write();

function acknowledgeCommit(
  label: string,
  editBase: Uint8Array | null,
  before: Uint8Array,
  beforePassword: string | undefined,
  after: Uint8Array,
  document: PdfDocument,
  options: DocumentOpGuard,
  sourceGeneration: number,
): void {
  // Store subscribers run synchronously and can open/close a source during publication.
  // Check before each observable step so the old commit never dirties a new source.
  const assertAdopted = () => {
    const current = documentStore.getState();
    if (
      current.doc !== document ||
      current.sourceGeneration !== sourceGeneration ||
      document.isDisposed
    )
      throw new DocumentOpCommittedError();
  };
  try {
    assertAdopted();
    // Text and image edits made in edit mode before this operation: their own step,
    // since re-attaching the editor to the result drops its command stack.
    if (editBase)
      historyStore.getState().push('edit: typed text', editBase, undefined, beforePassword);
    historyStore.getState().push(label, before, options.run, beforePassword);
    assertAdopted();
    documentStore.getState().setDirty(true);
    (options.commit ?? byPerson)(() => pdfEdits.changed(placeOf(label)));
    assertAdopted();
    options.onCommitted?.({ document, before, after });
  } catch {
    throw new DocumentOpCommittedError();
  }
}

/**
 * The shared pipeline: flush pending edits, make new bytes from the current ones and
 * install them with one history entry. Unchanged bytes commit nothing.
 */
async function commitOp(
  label: string,
  guard: DocumentOpOptions,
  produce: (
    before: Uint8Array,
    assertCurrent: () => void,
    password: string | undefined,
  ) => Promise<Uint8Array>,
): Promise<boolean> {
  const once = async (): Promise<boolean> => {
    // edits typed before the operation land first: they are not a change during it
    if (!(await settleTextEdits()) && !guard.typing) return false;
    const st = documentStore.getState();
    if (!st.doc || !st.file) return false;
    const assertCurrent = captureDocumentOp(guard);
    assertCurrent();
    const editBase = unrecordedEditBase();
    const before = await currentDocumentBytes();
    if (!before) return false;
    assertCurrent();
    const after = await produce(before, assertCurrent, st.password);
    // a word still being composed, or waiting for its font, would go with the old document
    if (guard.typing) await settleTextEdits();
    assertCurrent();
    if (after === before) return true;
    const committed = await documentStore
      .getState()
      .replaceBytes(after, guard.password, assertCurrent, (document) => {
        acknowledgeCommit(
          label,
          editBase && !sameBytes(editBase, before) ? editBase : null,
          before,
          st.password,
          after,
          document,
          guard,
          st.sourceGeneration,
        );
      });
    const current = documentStore.getState();
    return (
      !!committed && current.doc === committed && current.sourceGeneration === st.sourceGeneration
    );
  };
  try {
    return await takeTurn(guard.typing ? 'typing' : label, async () => {
      for (;;)
        try {
          return await once();
        } catch (error) {
          if (!guard.typing || !(error instanceof DocumentOpOvertaken)) throw error;
        }
    });
  } catch (e) {
    if (e instanceof DocumentOpCommittedError || e instanceof DocumentOpRefused) throw e;
    if (!(e instanceof DocumentOpCancelled))
      uiStore.getState().showError(t('dialogs.error.title'), errorMessage(e), isInputMistake(e));
    return false;
  }
}

/** The bytes that `op` makes on the page. */
const onPage =
  (op: (doc: PdfDocument) => unknown, opts: DocumentOpOptions): Parameters<typeof commitOp>[2] =>
  async (before, assertCurrent, password) => {
    const doc = opts.writesPages
      ? await (await import('@/engine/text/pdfdoc/prepareForEditing')).openToWrite(before, password)
      : await PdfDocument.open(before, password);
    try {
      assertCurrent();
      await op(doc);
      await drawUndrawnText(doc);
      assertCurrent();
      const after = await finishedSave(() => (opts.save ?? rawDocument)(doc));
      return !opts.keep || opts.keep(before, after) ? after : before;
    } finally {
      doc.dispose();
    }
  };

/**
 * Apply `op` to the open document and commit the result. `label` says what changes and where,
 * `rotate: page 1`, for the AI that reads the document (docs/spec/agent-rpc.md, Places).
 */
export const runDocumentOp = (
  label: string,
  op: (doc: PdfDocument) => void | Promise<void>,
  opts: DocumentOpOptions = {},
): Promise<boolean> => commitOp(label, opts, onPage(op, opts));

/** Apply a small change of `operations.ts`, in the PDFium worker when the document is large. */
export function runEdit<Name extends EditName>(
  label: string,
  name: Name,
  args: EditArgs<Name>,
  opts: DocumentOpGuard & Pick<DocumentOpOptions, 'typing' | 'password'> = {},
): Promise<boolean> {
  const change = onPage((doc) => applyEdit(doc, name, ...args), opts);
  return commitOp(label, opts, (before, assertCurrent, password) =>
    runOperation('edit', before, password, [name, ...args], assertCurrent, undefined, () =>
      change(before, assertCurrent, password),
    ),
  );
}

/** Apply an operation of `operations.ts` at `place`, in the PDFium worker when it can, and commit. */
export function runNamedOp<Name extends Exclude<OperationName, 'redact' | 'redactTexts'>>(
  name: Name,
  args: OperationArgs<Name>,
  place: string,
  opts: DocumentOpGuard = {},
): Promise<boolean> {
  return commitOp(
    `${name}: ${place}`,
    opts,
    (before, assertCurrent, password) =>
      runOperation(name, before, password, args, assertCurrent) as Promise<Uint8Array>,
  );
}

/** Apply a bytes → bytes transformation (e.g. a text replacement) and commit. */
export function runBytesOp(
  label: string,
  op: Parameters<typeof commitOp>[2],
  opts: DocumentOpGuard = {},
): Promise<boolean> {
  return commitOp(label, opts, op);
}

/**
 * Restore the state before the newest `steps` undo (or redo) snapshots in one
 * replacement, when `matches` accepts them and `inEditor` finds no step in the editor. Runs
 * after a running restore; ignored while an operation or the busy overlay is running; history
 * and dirty state change only once the bytes are installed.
 */
async function restoreSnapshot(
  direction: 'undo' | 'redo',
  steps = 1,
  matches: (entries: readonly Snapshot[]) => boolean = () => true,
  inEditor = () => false,
  commit = byPerson,
): Promise<boolean> {
  try {
    return await takeTurn('restore', async () => {
      if (isEditorAttached() && inEditor()) {
        editorStore[direction]();
        return true;
      }
      const stack = () => {
        const history = historyStore.getState();
        return direction === 'undo' ? history.past : history.future;
      };
      const tail = stack().slice(-steps);
      if (!steps || tail.length !== steps || !matches(tail)) return false;
      // Edits undone in edit mode come back with Redo after this step is redone.
      const redone = direction === 'undo' && steps === 1 ? await redoneEditBytes() : null;
      // an edit made while the current bytes are finished is in no snapshot: the restore gives way
      const assertCurrent = captureDocumentOp({});
      const current = await currentDocumentBytes();
      if (!current) return false;
      // each entry holds the password that opens its bytes: a protect, a password change or
      // removing security changes it, so the restored bytes open with their own
      const currentPassword = documentStore.getState().password;
      const unchanged = () => {
        assertCurrent();
        const now = stack();
        if (tail.some((entry, index) => now[now.length - steps + index] !== entry))
          throw new DocumentOpCancelled();
      };
      const installed = await documentStore
        .getState()
        .replaceBytes(tail[0]!.bytes, tail[0]!.password ?? null, unchanged, () => {
          let bytes = current;
          let password = currentPassword;
          if (redone && !sameBytes(redone, current))
            historyStore.setState((history) => ({
              future: [
                ...history.future,
                { label: 'edit', bytes: redone, ...(password !== undefined ? { password } : {}) },
              ],
            }));
          for (let step = 0; step < steps; step++) {
            const store = historyStore.getState();
            const popped = (
              direction === 'undo' ? store.popUndo(bytes, password) : store.popRedo(bytes, password)
            )!;
            bytes = popped.bytes;
            password = popped.password;
            const undone = direction === 'undo' ? 'undone: ' : '';
            commit(() => pdfEdits.changed(placeOf(popped.label, undone)));
          }
          documentStore.getState().setDirty(true);
        });
      return installed !== null;
    });
  } catch (error) {
    if (error instanceof DocumentOpCancelled) return false;
    throw error;
  }
}

export const undoDocumentOp = () => restoreSnapshot('undo');
export const redoDocumentOp = () => restoreSnapshot('redo');

/** Undo the newest `count` entries as one step, only when they are all `run`'s. */
export function undoRunEntries(run: string, count: number, commit = byPerson): Promise<boolean> {
  const own = (entries: readonly Snapshot[]) => entries.every((entry) => entry.run === run);
  return restoreSnapshot('undo', count, own, undefined, commit);
}

/** Edit mode consumes its current command stack before the older document entries. */
export const undoEditorOp = () =>
  restoreSnapshot('undo', 1, undefined, () => editorStore.history.canUndo);
export const redoEditorOp = () =>
  restoreSnapshot('redo', 1, undefined, () => editorStore.history.canRedo);

/** Read-only computation over the current document and its bytes (editor changes flushed first). */
export async function readDocument<T>(
  label: string,
  fn: (doc: PdfDocument, bytes: Uint8Array) => Promise<T> | T,
): Promise<T | null> {
  // never under another operation's overlay, which its end would clear
  if ((typedCommit() && !(await typedIn())) || blocked()) return null;
  return withBusy(label, async () => {
    // the overlay paints before the read's work starts (shell.md, Long actions give
    // immediate, visible progress); an operation keeps its guard's timing
    await nextPaint();
    // edits typed before the read land first: the read includes them
    if (!(await settleTextEdits())) return null;
    const st = documentStore.getState();
    const doc = st.doc;
    if (!doc || doc.isDisposed || st.loading) return null;
    const isCurrent = () => {
      const current = documentStore.getState();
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
      const result = await fn(doc, bytes);
      return isCurrent() ? result : null;
    } catch (error) {
      // Disposal during an asynchronous encoder may throw from the old document.
      if (!isCurrent()) return null;
      throw error;
    }
  });
}
