// SPDX-License-Identifier: Apache-2.0
/**
 * What changes the open document runs one after the other, in the order the person asked for it
 * (docs/spec/editors/pdf.md, One after the other).
 */
import { tick } from 'svelte';
import { tabStops, usable } from '@gladoffice/ui/keep-focus';
import type { PdfDocument } from '@/engine/pdfium/document';
import { isFocusInContentEditable } from '@/engine/text/util/dom';
import { documentStore } from '@/app/stores/documentStore';
import { uiStore } from '@/app/stores/uiStore';

let working: Promise<void> | null = null;

/** Holds the document until the returned function is called; only when it is not `blocked`. */
function holdDocument(): () => void {
  let through!: () => void;
  working = new Promise((resolve) => (through = resolve));
  return () => {
    working = null;
    through();
  };
}

/** An overlay that owns the document; a pending font load is waited out by `currentDocumentBytes`. */
const covered = () => ![null, 'textFonts'].includes(uiStore.getState().busy);

/** Another operation owns the document, or an overlay does (N-up, split, print, conversion). */
export const blocked = (): boolean => !!working || covered();

/** Waits for what `blocked` found; ask again after, as another may have gone first. */
const unblocked = () =>
  working ??
  new Promise<void>((resolve) => {
    const stop = uiStore.subscribe(() => {
      if (covered()) return;
      stop();
      resolve();
    });
  });

/**
 * Puts in bytes that no operation made: a save's own, or the repairs of edit mode. An operation
 * that is open keeps its document and these wait; null when it has changed the document since.
 */
export async function adoptBytes(
  bytes: Uint8Array,
  assertCurrent: () => void,
  repaired?: Uint8Array,
): Promise<PdfDocument | null> {
  const { doc, replaceBytes } = documentStore.getState();
  while (blocked()) await unblocked();
  if (documentStore.getState().doc !== doc) return null;
  const release = holdDocument();
  try {
    return await replaceBytes(bytes, undefined, assertCurrent, undefined, repaired);
  } finally {
    release();
  }
}

let typed: Promise<boolean> | null = null;

/** The newest commit of something typed; a save waits for it. */
export const typedCommit = () => typed;

/** For a print or an export, before it takes its document; false when another file is open by then. */
export async function typedIn(): Promise<boolean> {
  const { sourceGeneration } = documentStore.getState();
  while (typed) await typed.catch(() => false);
  return documentStore.getState().sourceGeneration === sourceGeneration;
}

/**
 * Typed text is never refused: its commits run one after the other, each once the document is
 * free. False when another file is open by then.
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

let focused: HTMLElement | null = null;
/** Where the focus goes when the operation takes `focused` away (a deleted comment). */
let others: HTMLElement[] = [];

/**
 * The next controls of a side panel, then those before, then the page; only the page after a
 * mouse press, as a later Space must run nothing (docs/spec/accessibility.md, Keyboard).
 */
function around(at: HTMLElement): HTMLElement[] {
  const panel = at.closest<HTMLElement>(
    '[data-testid="pdf-sidebar-content"], [data-testid="properties-panel"]',
  );
  if (!panel) return [];
  const stops = at.matches(':focus-visible') ? tabStops(panel) : [];
  const index = stops.indexOf(at);
  const stage = document.querySelector<HTMLElement>('[data-testid="page-stage"]');
  return [
    ...stops.slice(index + 1),
    ...stops.slice(0, Math.max(0, index)).reverse(),
    ...(stage ? [stage] : []),
  ];
}

/** A key held since before the operation: it would delete comment after comment. */
const heldKey = (event: KeyboardEvent) => {
  if (event.repeat && /^(?:Enter| )$/.test(event.key)) event.preventDefault();
};

/**
 * What goes before an operation, asked again after each wait, as those asked for first go on
 * first: the text being typed, which leaving it commits; for an undo or redo (`restore`) also the
 * running one, and for a `save` whatever runs.
 */
export function ahead(label: string): Promise<unknown> | null {
  if (isFocusInContentEditable()) (document.activeElement as HTMLElement).blur();
  if (typed) return typed.catch(() => false);
  const restoring = label === 'restore' && [null, label].includes(uiStore.getState().busy);
  return restoring || label === 'save' ? working : null;
}

/**
 * Runs `work` when nothing else has the document. All typed text is in it by then, and the
 * editor takes no input until the end; only the commit of a typed text (`typing`) leaves it
 * open, as tabbing through a form must stay quick.
 */
export async function takeTurn(label: string, work: () => Promise<boolean>): Promise<boolean> {
  const { setBusy } = uiStore.getState();
  const { sourceGeneration } = documentStore.getState();
  const active = () =>
    document.activeElement === document.body ? null : (document.activeElement as HTMLElement);
  let at = active();
  if (label !== 'typing') {
    for (let first; (first = ahead(label)); at = active() ?? at) {
      uiStore.setState({ waiting: true });
      await first;
    }
    uiStore.setState({ waiting: false });
  }
  // text that waits for a font is not in the document yet: no undo before it is
  if (blocked() || (label === 'restore' && uiStore.getState().busy)) return false;
  if (documentStore.getState().sourceGeneration !== sourceGeneration) return false;
  // only one that runs, so a refused one or a Save leaves nothing to give the focus to
  if (label !== 'typing' && at) {
    focused = at;
    others = around(at);
  }
  const release = holdDocument();
  setBusy(label, label !== 'typing');
  try {
    return await work();
  } finally {
    setBusy(null);
    release();
    if (label !== 'typing') {
      await tick();
      // when the next one has begun, its end gives the focus back
      if (!uiStore.getState().inert) {
        // after the last Undo its button is off: to the next one on (QuickAccess, offToNext)
        const after =
          focused?.matches(':disabled') &&
          focused.parentElement?.querySelector<HTMLElement>(':disabled ~ :enabled');
        const to = [focused, after || null, ...others].find((el) => el && usable(el));
        if (document.activeElement === document.body) to?.focus({ preventScroll: true });
        // also when the next comment took over the button and its focus
        const now = active();
        if (others.length && now?.matches('button')) {
          now.addEventListener('keydown', heldKey);
          now.addEventListener('blur', () => now.removeEventListener('keydown', heldKey), {
            once: true,
          });
        }
        focused = null;
        others = [];
      }
    }
  }
}
