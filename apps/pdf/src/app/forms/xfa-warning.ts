// SPDX-License-Identifier: Apache-2.0
import type { PdfDocument } from '@/engine/pdfium/document';
import { detectXfaForm } from '@/engine/pdfium/xfa';

export interface XfaWarningSnapshot {
  document: PdfDocument | null;
  /** Stable across edits and Save As, new for each opened source document. */
  documentKey: unknown;
  revision: unknown;
  canSave: boolean;
  /** False only when the host will persist the original bytes without rewriting. */
  willRewrite: boolean;
}

/** Object identity is the request token. Hosts must pass this exact object back. */
export interface XfaWarningState {
  readonly kind: 'open' | 'save';
}

export interface XfaWarningLabels {
  title: string;
  openMessage: string;
  saveTitle: string;
  saveMessage: string;
  continueSave: string;
  close: string;
  cancel: string;
}

export function createXfaWarningController(host: {
  getSnapshot(): XfaWarningSnapshot;
  onChange(state: XfaWarningState | null): void;
}) {
  let disposed = false;
  let previous: XfaWarningSnapshot | undefined;
  let xfa = false;
  let noticed = false;
  let state: XfaWarningState | null = null;
  let pending: { snapshot: XfaWarningSnapshot; resolve(accepted: boolean): void } | undefined;

  function publish(next: XfaWarningState | null) {
    if (state === next) return;
    state = next;
    host.onChange(next);
  }

  function finish(accepted: boolean) {
    const request = pending;
    pending = undefined;
    publish(null);
    request?.resolve(accepted);
  }

  function sameTarget(a: XfaWarningSnapshot, b: XfaWarningSnapshot) {
    return (
      a.document === b.document &&
      Object.is(a.documentKey, b.documentKey) &&
      Object.is(a.revision, b.revision) &&
      a.willRewrite === b.willRewrite
    );
  }

  function sync() {
    if (disposed) return;
    const snapshot = { ...host.getSnapshot() };
    if (pending && (!sameTarget(pending.snapshot, snapshot) || !snapshot.canSave)) finish(false);
    const newSource = !previous || !Object.is(previous.documentKey, snapshot.documentKey);
    if (newSource || !snapshot.document || snapshot.document.isDisposed) {
      finish(false);
      xfa = false;
      noticed = false;
    }
    if (
      snapshot.document &&
      !snapshot.document.isDisposed &&
      (newSource || previous?.document !== snapshot.document)
    ) {
      // The document wrapper rejects disposed handles before calling into WASM.
      try {
        void snapshot.document.pageCount;
        xfa ||= detectXfaForm(snapshot.document.m, snapshot.document.handle);
      } catch {
        /* A disposed target cannot produce a new warning. */
      }
    }
    previous = snapshot;
    if (!noticed && snapshot.document && !snapshot.document.isDisposed && xfa) {
      noticed = true;
      publish(Object.freeze({ kind: 'open' }));
    }
  }

  return {
    getState: () => state,
    sync,
    async beforeSave(reason: 'user' | 'recovery'): Promise<boolean> {
      if (disposed) return false;
      // Recovery does not disturb an open notice or a pending user confirmation.
      if (reason === 'recovery') {
        const snapshot = host.getSnapshot();
        return !!snapshot.document && !snapshot.document.isDisposed && snapshot.canSave;
      }
      sync();
      const snapshot = { ...host.getSnapshot() };
      if (!snapshot.canSave || !snapshot.document || snapshot.document.isDisposed) return false;
      if (!snapshot.willRewrite || !xfa) return true;
      finish(false);
      return new Promise<boolean>((resolve) => {
        pending = { snapshot, resolve };
        publish(Object.freeze({ kind: 'save' }));
      });
    },
    respond(expected: XfaWarningState, accepted: boolean) {
      if (disposed || state !== expected) return;
      const current = host.getSnapshot();
      const valid =
        !!pending &&
        !!current.document &&
        !current.document.isDisposed &&
        current.canSave &&
        sameTarget(pending.snapshot, current);
      finish(accepted && valid);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      finish(false);
      previous = undefined;
    },
  };
}
