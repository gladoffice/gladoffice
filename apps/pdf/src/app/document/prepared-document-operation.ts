// SPDX-License-Identifier: Apache-2.0
import { PdfDocument, type PageInfo } from '@/engine/pdfium/document';
import {
  currentDocumentBytes,
  editorStore,
  attachToCurrentDocument,
} from '@/app/editor/editorSession';
import { useDocumentStore, type DocumentState } from '@/app/stores/documentStore';
import { MAX_ENTRIES, useHistoryStore } from '@/app/stores/historyStore';
import { pdfMutationGate } from './mutation-reservation';
import { publishStagedCommit } from './commit-publication';

export class PreparedDocumentConflict extends Error {
  constructor() {
    super('The staged PDF transaction is no longer current');
  }
}

export interface PreparedDocumentDecision {
  readonly document: PdfDocument;
  readonly sourceGeneration: number;
  readonly revision: number;
  readonly pageRevisions: readonly number[];
  readonly observerFailures: number;
}
export interface PreparedDocumentOperation {
  /** Synchronous and idempotent. Never recomputes the inverse. */
  commit(): PreparedDocumentDecision;
  /** Durable even when an observer throws or the commit reply is lost. */
  decision(): PreparedDocumentDecision | null;
  /** Abort before commit, or release the source lock after acknowledged host commit. */
  release(): void;
  /** Retryable post-release live-model reattachment; never waits on its own lock. */
  afterRelease(): Promise<void>;
}

function sameSource(expected: DocumentState): boolean {
  const now = useDocumentStore.getState();
  return (
    now.doc === expected.doc &&
    !now.doc?.isDisposed &&
    !now.loading &&
    now.sourceGeneration === expected.sourceGeneration &&
    now.file === expected.file &&
    now.revision === expected.revision &&
    now.pageRevisions === expected.pageRevisions &&
    now.password === expected.password &&
    now.formScripts === expected.formScripts &&
    now.dirty === expected.dirty
  );
}

/** Stage native bytes first, then acquire a private source reservation without an await gap. */
export async function prepareReservedDocumentOp(
  label: string,
  transform: (before: Uint8Array) => Promise<Uint8Array>,
  assertCurrent: () => void,
  onReserved?: (operation: PreparedDocumentOperation) => void,
): Promise<PreparedDocumentOperation> {
  const lease = pdfMutationGate.enter();
  const source = useDocumentStore.getState();
  const history = useHistoryStore.getState();
  const capturedEditor = editorStore.document;
  let prepared: PdfDocument | null = null;
  let before!: Uint8Array;
  let after!: Uint8Array;
  let pages!: PageInfo[];
  const assertSource = () => {
    assertCurrent();
    if (
      !source.doc ||
      !source.file ||
      !sameSource(source) ||
      editorStore.document !== capturedEditor ||
      (capturedEditor && capturedEditor.hostDocument !== source.doc) ||
      useHistoryStore.getState() !== history
    )
      throw new PreparedDocumentConflict();
  };
  try {
    assertSource();
    const snapshot = await currentDocumentBytes();
    assertSource();
    if (!snapshot) throw new PreparedDocumentConflict();
    before = snapshot.slice();
    after = (await transform(before.slice())).slice();
    assertSource();
    prepared = await PdfDocument.open(after, source.password);
    assertSource();
    pages = prepared.allPageInfos();
  } catch (error) {
    prepared?.dispose();
    throw error;
  } finally {
    lease.release();
  }
  const reservation = pdfMutationGate.reserve();
  if (!reservation) {
    prepared!.dispose();
    throw new PreparedDocumentConflict();
  }
  try {
    assertSource();
  } catch (error) {
    reservation.release();
    prepared!.dispose();
    throw error;
  }
  const replacement = prepared!;
  let released = false;
  let publishing = false;
  let releaseRequested = false;
  let nativeCleanupComplete = false;
  let editorCleanupComplete = false;
  let reattached = false;
  let reattaching: Promise<void> | null = null;
  let decision: PreparedDocumentDecision | null = null;
  const cleanupNative = () => {
    if (nativeCleanupComplete || publishing) return;
    // Cleanup has its own retryable state; neither an abort nor an adopted
    // decision may be forgotten merely because a native teardown threw.
    if (decision && capturedEditor && !editorCleanupComplete) {
      capturedEditor.dispose();
      editorCleanupComplete = true;
    }
    (decision ? source.doc! : replacement).dispose();
    nativeCleanupComplete = true;
  };
  const operation: PreparedDocumentOperation = {
    decision: () => decision,
    release() {
      released = true;
      if (publishing) {
        releaseRequested = true;
        return;
      }
      try {
        cleanupNative();
      } finally {
        reservation.release();
      }
    },
    afterRelease() {
      if (!released || pdfMutationGate.ownsReservation(reservation))
        return Promise.reject(new PreparedDocumentConflict());
      if (!decision || !capturedEditor || reattached) return Promise.resolve();
      if (reattaching) return reattaching;
      const work = (async () => {
        cleanupNative();
        const isAdopted = () =>
          useDocumentStore.getState().doc === replacement &&
          useDocumentStore.getState().sourceGeneration === source.sourceGeneration &&
          !replacement.isDisposed;
        if (!isAdopted() || pdfMutationGate.reserved) throw new PreparedDocumentConflict();
        await attachToCurrentDocument();
        if (!isAdopted() || editorStore.document?.hostDocument !== replacement)
          throw new PreparedDocumentConflict();
        reattached = true;
      })().finally(() => {
        if (reattaching === work) reattaching = null;
      });
      reattaching = work;
      return work;
    },
    commit() {
      if (decision) {
        cleanupNative();
        return decision;
      }
      if (released || !pdfMutationGate.ownsReservation(reservation))
        throw new PreparedDocumentConflict();
      assertSource();
      // All fallible parsing, validation and allocation precedes the first store swap.
      const nextHistory = {
        past: [...history.past, { label, bytes: before }].slice(-MAX_ENTRIES),
        future: [],
      };
      const nextSource = {
        doc: replacement,
        file: { ...source.file!, bytes: after },
        pages,
        pageRevisions: pages.map((_, i) => (source.pageRevisions[i] ?? 0) + 1),
        revision: source.revision + 1,
        synced: true,
        dirty: true,
      };
      const committed = {
        document: replacement,
        sourceGeneration: source.sourceGeneration,
        revision: nextSource.revision,
        pageRevisions: [...nextSource.pageRevisions],
        observerFailures: 0,
      };
      publishing = true;
      try {
        const publication = publishStagedCommit(reservation, () => {
          // The private token permits only these prepared swaps, never a general
          // re-entrant bypass of ordinary mutation authorities.
          useHistoryStore.setState(nextHistory);
          useDocumentStore.setState(nextSource);
          decision = committed;
          if (capturedEditor) editorStore.detachReserved(capturedEditor, reservation);
        });
        committed.observerFailures = publication.observerFailures;
      } finally {
        publishing = false;
        // Replayed commit/release requests from observers cannot dispose a
        // promised live previous document or unlock mutations mid-publication.
        if (releaseRequested) operation.release();
      }
      // Observers see a valid previous document and a fully installed new source.
      cleanupNative();
      return committed;
    },
  };
  try {
    onReserved?.(operation);
  } catch (error) {
    operation.release();
    throw error;
  }
  return operation;
}
