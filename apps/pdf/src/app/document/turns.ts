// SPDX-License-Identifier: Apache-2.0
/**
 * What changes the open document runs one after the other, in the order the person asked for it
 * (docs/spec/editors/pdf.md, One after the other).
 */
import type { PdfDocument } from '@/engine/pdfium/document';
import type { Rect } from '@/engine/pdfium/links';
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

/** Waits until the document is free and lets the undos queued for it go first; ask again after. */
async function unblocked(): Promise<void> {
  while (blocked()) await (working ?? uncovered());
}

/**
 * Puts in bytes that no operation made: a save's own, or the repairs of edit mode. An operation
 * that is open keeps its document and these wait; null when it has changed the document since.
 */
export async function adoptBytes(
  bytes: Uint8Array,
  assertCurrent: () => void,
): Promise<PdfDocument | null> {
  const { doc, replaceBytes } = documentStore.getState();
  while (blocked()) await unblocked();
  if (documentStore.getState().doc !== doc) return null;
  const release = holdDocument();
  try {
    return await replaceBytes(bytes, undefined, assertCurrent);
  } finally {
    release();
  }
}

let typed: Promise<boolean> | null = null;

/** The newest commit of something typed; a save waits for it. */
export const typedCommit = () => typed;

/**
 * Typed text is never dropped as other requests are while the document is busy: its commits run
 * one after the other, each once the document is free. False when another file is open by then.
 */
export function commitTyped(commit: () => Promise<boolean>): Promise<boolean> {
  const { sourceGeneration } = documentStore.getState();
  const previous = typed;
  const work = (async () => {
    if (previous) await previous.catch(() => false);
    while (blocked()) await unblocked();
    return documentStore.getState().sourceGeneration === sourceGeneration && commit();
  })();
  typed = work;
  const done = () => {
    if (typed === work) typed = null;
  };
  // the caller hears of an error
  work.then(done, done);
  return work;
}

/** `commitTyped` for a mark or field, found again when what it waited for moved it or its page. */
export function commitTypedInto<T extends { index: number; name: string; rect: Rect }>(
  read: (doc: PdfDocument, pageIndex: number, revision: number) => T[],
  pageIndex: number,
  index: number,
  commit: (pageIndex: number, index: number) => Promise<boolean>,
): Promise<boolean> {
  const before = documentStore.getState();
  const on = (page: number, { doc, pageRevisions } = documentStore.getState()) =>
    doc && !doc.isDisposed ? read(doc, page, pageRevisions[page] ?? 0) : [];
  const target = on(pageIndex).find((item) => item.index === index);
  const rect = JSON.stringify(target?.rect);
  // some files name no marks, and the buttons of one group share their name
  const same = (item: T) =>
    item.name === target?.name &&
    ((item.name && item.index === index) || JSON.stringify(item.rect) === rect);
  return commitTyped(async () => {
    const { doc, pages } = documentStore.getState();
    if (doc === before.doc) return commit(pageIndex, index);
    for (const page of [pageIndex, ...pages.keys()]) {
      const found = on(page).find(same);
      if (found) return commit(page, found.index);
    }
    return false;
  });
}
