// SPDX-License-Identifier: Apache-2.0
/**
 * Page renders and searches off the page thread (docs/spec/editors/pdf.md, PDFium off the
 * page thread). The page's PDFium document stays the document of record; the PDFium worker
 * holds a read-only copy of it and draws and searches that copy.
 *
 * Sync point: the document store installs a document only from bytes (open, every
 * operation, undo, redo), and its `file.bytes` are those bytes, so each time the store's
 * document changes the worker reopens them. The one change made in place, an edit-mode
 * edit, moves that page's revision: such a page is drawn and searched on the page thread
 * until the store installs the next document.
 *
 * The worker starts once the document has opened and the page is idle; until then, and
 * wherever there is no worker, pages are drawn on the page thread as before.
 */
import { documentStore } from '@/app/stores/documentStore';
import { readAccessibility, type PdfAccessibility } from '@/engine/pdfium/accessibility';
import type { PdfDocument } from '@/engine/pdfium/document';
import { pdfiumSource } from '@/engine/pdfium/module';
import { renderPage, type RenderedBitmap } from '@/engine/pdfium/render';
import { searchPage, type SearchHit } from '@/engine/pdfium/textsel';
import type { SearchOptions } from '@/engine/pdfium/mirror';
import type { PdfiumWorker } from '@/engine/pdfium/worker-client';

/** the worker's slot holding the copy of the open document */
const VIEW = 'view';

let worker: PdfiumWorker | null = null;
/** no worker here, or it failed: the page thread does everything from now on */
let pageThreadOnly = false;
let starting: (() => void) | null = null;
/** the store's document the worker's copy was opened from */
let mirrored: PdfDocument | null = null;
/** the worker could not open that copy */
let failed = false;
/** pages changed in place since the copy was opened; 'all' when the page list moved */
let stale: Set<number> | 'all' = new Set();
let revisions: readonly number[] = [];

function openCopy(): void {
  const { doc, file, password } = documentStore.getState();
  if (!worker?.alive || !doc || !file || doc !== mirrored) return;
  // the page keeps its bytes; the worker gets its own copy, moved rather than cloned
  const bytes = file.bytes.slice();
  worker
    .call(
      {
        type: 'open',
        slot: VIEW,
        bytes,
        source: pdfiumSource(),
        ...(password !== undefined ? { password } : {}),
      },
      [bytes.buffer],
    )
    .catch(() => {
      if (mirrored === doc) failed = true;
    });
}

let loading: Promise<void> | null = null;
let create: (() => PdfiumWorker | null) | null = null;

function launch(): void {
  if (!create || worker || pageThreadOnly || !mirrored) return;
  try {
    worker = create();
  } catch {
    worker = null;
  }
  if (worker) openCopy();
  else pageThreadOnly = true;
}

/** Load the worker's client (a part of its own, not in the opening) and start it. */
function start(): Promise<void> {
  starting = null;
  if (worker || pageThreadOnly || !mirrored) return Promise.resolve();
  loading ??= import('@/engine/pdfium/worker-client')
    .then(
      ({ createPdfiumWorker }) => {
        create = createPdfiumWorker;
        launch();
      },
      () => {
        pageThreadOnly = true;
      },
    )
    .finally(() => {
      loading = null;
    });
  return loading;
}

/** End the worker, whatever it does; a new one opens the document, at once so it draws the pages. */
export function restartDocumentWorker(): void {
  worker?.dispose();
  worker = null;
  pageThreadOnly = false;
  launch();
}

/** Start the worker when the page is next idle: the opening's first pages need no wait. */
function startWhenIdle(): void {
  if (starting || loading || worker || pageThreadOnly) return;
  const idle = (globalThis as { requestIdleCallback?: typeof requestIdleCallback })
    .requestIdleCallback;
  if (typeof idle === 'function') {
    const handle = idle(() => void start(), { timeout: 2000 });
    starting = () => cancelIdleCallback(handle);
  } else {
    const handle = setTimeout(() => void start(), 500);
    starting = () => clearTimeout(handle);
  }
}

function follow(state: ReturnType<typeof documentStore.getState>): void {
  if (state.doc !== mirrored) {
    mirrored = state.doc;
    failed = false;
    stale = new Set();
    revisions = state.pageRevisions;
    if (!state.doc) {
      // nothing open: let the worker and its PDFium go
      starting?.();
      starting = null;
      worker?.dispose();
      worker = null;
      // the next file may have one again: what ended it can be an operation on a large one
      pageThreadOnly = false;
      return;
    }
    // PDFium gives no memory back: a large file's next version gets a new worker
    if (worker?.alive && state.file!.bytes.length >= 100_000_000) restartDocumentWorker();
    else if (worker?.alive) openCopy();
    else if (worker) pageThreadOnly = true;
    else startWhenIdle();
    return;
  }
  if (state.pageRevisions === revisions || stale === 'all') return;
  const next = state.pageRevisions;
  if (next.length !== revisions.length) stale = 'all';
  else for (let i = 0; i < next.length; i++) if (next[i] !== revisions[i]) stale.add(i);
  revisions = next;
}

documentStore.subscribe((state) => follow(state));
follow(documentStore.getState());

/** The worker, when its copy is `doc` as the store holds it for `page` (every page if none). */
function workerFor(doc: PdfDocument, page?: number): PdfiumWorker | null {
  if (!worker?.alive || failed || doc !== mirrored) return null;
  if (stale === 'all' || (page === undefined ? stale.size > 0 : stale.has(page))) return null;
  return worker;
}

/** Draw a page of the open document: in the worker when it can, else here. */
export async function renderPageBitmap(
  doc: PdfDocument,
  page: number,
  scale: number,
): Promise<RenderedBitmap> {
  const own = workerFor(doc, page);
  if (own) {
    try {
      return await own.call<RenderedBitmap>({ type: 'render', slot: VIEW, page, scale });
    } catch (error) {
      if (doc.isDisposed) throw error;
      // the worker failed or lost its copy: this page is drawn here instead
    }
  }
  return renderPage(doc, page, { scale });
}

/** Find `query` on one page of the open document: in the worker when it can, else here. */
export async function searchPageHits(
  doc: PdfDocument,
  page: number,
  query: string,
  options: SearchOptions,
): Promise<SearchHit[]> {
  const own = workerFor(doc, page);
  if (own) {
    try {
      return await own.call<SearchHit[]>({ type: 'search', slot: VIEW, page, query, options });
    } catch (error) {
      if (doc.isDisposed) throw error;
    }
  }
  return searchPage(doc, page, query, options);
}

/** What the open document lacks: in the worker when it can, as every page is read. */
export async function accessibilityOf(doc: PdfDocument): Promise<PdfAccessibility> {
  const own = workerFor(doc);
  if (own) {
    try {
      return await own.call<PdfAccessibility>({ type: 'accessibility', slot: VIEW });
    } catch (error) {
      if (doc.isDisposed) throw error;
    }
  }
  return readAccessibility(doc);
}

/**
 * The warm worker for OCR (pdf.md, OCR), started now if the idle start has not come yet:
 * `slot` names its copy of the open document when that copy is the document as stored
 * (no page changed in place), else null. Null when there is no worker; with `revive` a new one
 * takes the place of one that failed.
 */
export async function openDocumentWorker(revive = false): Promise<{
  worker: PdfiumWorker;
  slot: string | null;
} | null> {
  if (revive && (pageThreadOnly || worker?.alive === false)) restartDocumentWorker();
  if (!worker && mirrored) {
    starting?.();
    await start();
  }
  const doc = documentStore.getState().doc;
  if (!worker?.alive) return null;
  return { worker, slot: doc && workerFor(doc) ? VIEW : null };
}
