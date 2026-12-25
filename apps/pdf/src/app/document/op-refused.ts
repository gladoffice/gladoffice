// SPDX-License-Identifier: Apache-2.0
/**
 * The store-free part of runDocumentOp's contract, so the headless ops (src/headless)
 * share the in-app refusals and op types.
 */
import type { PdfDocument } from '../../engine/pdfium/document';

/**
 * Thrown by an operation to refuse it with a message for its caller (an AI tool):
 * nothing changes, no error dialog, and the error reaches the caller.
 */
export class DocumentOpRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DocumentOpRefused';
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
  /** Ends a redaction at once, as its Cancel does. */
  signal?: AbortSignal;
  /** Synchronous acknowledgement after the bytes, history and dirty state are installed. */
  onCommitted?: (commit: DocumentOpCommit) => void;
  /** Tags the undo entry with the AI run that made this edit. */
  run?: string;
  /** Counts the change as that run's (docs/spec/agent-rpc.md, Places); without it, the person's. */
  commit?: (write: () => void) => void;
}
