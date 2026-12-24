// SPDX-License-Identifier: Apache-2.0
/**
 * What changes the open document runs one after the other, in the order the person asked for it
 * (docs/spec/editors/pdf.md, One after the other).
 */
import type { PdfDocument } from '@/engine/pdfium/document';
import { documentStore } from '@/app/stores/documentStore';
import { uiStore } from '@/app/stores/uiStore';

let working: Promise<void> | null = null;

/** Holds the document until the returned function is called; only when it is not `blocked`. */
export function holdDocument(): () => void {
  let through!: () => void;
  working = new Promise((resolve) => (through = resolve));
  return () => {
    working = null;
    through();
  };
}

/** The running operation, undo or redo; ask again after waiting, as another may be queued. */
export const operating = () => working;

/** The running undo or redo, which the next one waits for: it alone shows no overlay. */
export const restoring = () => (uiStore.getState().busy ? null : working);

/** Waits for the running undo or redo and lets those queued behind it go first; ask again after. */
export async function settleRestores(): Promise<void> {
  while (restoring()) await restoring();
}

/** An overlay that owns the document; a pending font load is waited out by `currentDocumentBytes`. */
const covered = () => ![null, 'textFonts'].includes(uiStore.getState().busy);

/** Another operation owns the document, or an overlay does (N-up, split, print, conversion). */
export const blocked = (): boolean => !!working || covered();

const uncovered = () =>
  new Promise<void>((resolve) => {
    const stop = uiStore.subscribe(() => {
      if (covered()) return;
      stop();
      resolve();
    });
  });

const OVERTAKEN = new Error('An operation started meanwhile.');

/**
 * Puts in bytes that no operation made: a save's own, or the repairs of edit mode. An operation
 * that is open keeps its document and these wait; null when it has changed the document since.
 */
export async function adoptBytes(
  bytes: Uint8Array,
  assertCurrent: () => void,
): Promise<PdfDocument | null> {
  const { doc, replaceBytes } = documentStore.getState();
  for (;;) {
    while (blocked()) await (working ?? uncovered());
    if (documentStore.getState().doc !== doc) return null;
    try {
      return await replaceBytes(bytes, undefined, () => {
        if (blocked()) throw OVERTAKEN;
        assertCurrent();
      });
    } catch (error) {
      if (error !== OVERTAKEN) throw error;
    }
  }
}
