// SPDX-License-Identifier: Apache-2.0
/** OCR: render → recognise → invisible text layer. */
import type { PdfDocument } from '../pdfium/document';
import { extractPageText } from '../pdfium/text';
import { ensureFallbackFontBytes } from '../pdfium/objects';
import { createOcrRenderer, type OcrRenderer } from './rasterClient';
import {
  createOcrWorker,
  recognizeBestOrientation,
  type OcrAssets,
  type OcrProgress,
  type OcrWorker,
} from '@gladoffice/ocr';
import { addInvisibleText } from './textLayer';

export { type OcrAssets } from '@gladoffice/ocr';
export { createOcrRenderer, workerOcrRenderer, type OcrRenderer } from './rasterClient';

export interface OcrOptions {
  langs?: string[];
  /** Render resolution for recognition (default 300). */
  dpi?: number;
  /** Leave pages alone when they already carry text (default true). */
  skipPagesWithText?: boolean;
  /** Words below this confidence (0..100) are dropped (default 30). */
  minConfidence?: number;
  /** Try the other three orientations when the first pass reads poorly (default true). */
  detectOrientation?: boolean;
  assets?: OcrAssets;
  /** Renders the pages (the caller keeps and disposes it); default a PDFium worker for this run. */
  renderer?: OcrRenderer;
  /** Keep the Tesseract worker for the next run (the editor; `KEEP_MS` idle, one language set). */
  keepWorker?: boolean;
  /** Called before each page is recognized; throw to stop (the document is a working copy). */
  beforePage?: () => void;
  onProgress?: (p: {
    page: number;
    done: number;
    total: number;
    status: string;
    progress: number;
  }) => void;
}

interface OcrResult {
  pagesProcessed: number;
  pagesSkipped: number;
  words: number;
}

/** True when the page has enough real text to count as "not scanned". */
export function pageHasText(doc: PdfDocument, pageIndex: number, threshold = 10): boolean {
  try {
    return extractPageText(doc, pageIndex).replace(/\s+/g, '').length >= threshold;
  } catch {
    return false;
  }
}

/** Run OCR over `pages` and add invisible text. The document is modified in place (not saved). */
export async function ocrPages(
  doc: PdfDocument,
  pages: number[],
  opts: OcrOptions = {},
): Promise<OcrResult> {
  const langs = opts.langs?.length ? opts.langs : ['eng'];
  const dpi = opts.dpi ?? 300;
  const result: OcrResult = { pagesProcessed: 0, pagesSkipped: 0, words: 0 };
  const todo = pages.filter((i) => {
    if ((opts.skipPagesWithText ?? true) && pageHasText(doc, i)) {
      result.pagesSkipped++;
      return false;
    }
    return true;
  });
  if (!todo.length) return result;
  let current = todo[0]!;
  let done = 0;
  const report = (p: OcrProgress) =>
    opts.onProgress?.({
      page: current,
      done,
      total: todo.length,
      status: p.status,
      progress: p.progress,
    });
  const tesseract = await ocrWorker(langs, opts.assets, report, opts.keepWorker ?? false);
  const worker = tesseract.worker;
  let renderer: OcrRenderer | undefined;
  let ok = false;
  try {
    renderer = opts.renderer ?? (await createOcrRenderer(doc));
    for (const i of todo) {
      opts.beforePage?.();
      current = i;
      const best = await recognizeBestOrientation(
        worker,
        (rotation) => renderer!.render(i, dpi, rotation),
        opts.detectOrientation ?? true,
      );
      await ensureFallbackFontBytes(
        best.words
          .filter((w) => w.confidence >= (opts.minConfidence ?? 30))
          .map((w) => w.text)
          .join(' '),
      );
      result.words += addInvisibleText(
        doc,
        i,
        best.words,
        { width: best.width, height: best.height, rotation: best.rotation },
        opts.minConfidence ?? 30,
      );
      result.pagesProcessed++;
      done++;
      report({ status: 'page done', progress: 1 });
    }
    ok = true;
  } finally {
    if (renderer !== opts.renderer) renderer?.dispose();
    await tesseract.release(ok);
  }
  return result;
}

/** How long a kept Tesseract worker waits for the next run. */
const KEEP_MS = 120_000;

interface KeptWorker {
  key: string;
  worker: Promise<OcrWorker>;
  /** the progress of the run using it now */
  report: ((p: OcrProgress) => void) | null;
  timer?: ReturnType<typeof setTimeout>;
}

let kept: KeptWorker | null = null;

function dropKept(): void {
  const entry = kept;
  if (!entry) return;
  kept = null;
  clearTimeout(entry.timer);
  void entry.worker.then((w) => w.terminate()).catch(() => {});
}

/**
 * A Tesseract worker for one run: a new one, or with `keep` the one kept from the last run
 * with the same languages (another set replaces it). `release(ok)` ends the run; a failed
 * run never leaves its worker for the next.
 */
async function ocrWorker(
  langs: string[],
  assets: OcrAssets | undefined,
  report: (p: OcrProgress) => void,
  keep: boolean,
): Promise<{ worker: OcrWorker; release(ok: boolean): Promise<void> }> {
  if (!keep) {
    const worker = await createOcrWorker(langs, assets, report);
    return { worker, release: () => worker.terminate().then(() => {}) };
  }
  const key = JSON.stringify([langs, assets ?? {}]);
  if (kept?.key !== key) dropKept();
  let entry = kept;
  if (!entry) {
    const fresh: KeptWorker = { key, worker: null!, report: null };
    fresh.worker = createOcrWorker(langs, assets, (p) => fresh.report?.(p));
    fresh.worker.catch(() => {
      if (kept === fresh) kept = null;
    });
    kept = entry = fresh;
  }
  clearTimeout(entry.timer);
  entry.report = report;
  const worker = await entry.worker;
  return {
    worker,
    async release(ok) {
      entry.report = null;
      if (kept !== entry) return;
      if (!ok) return dropKept();
      entry.timer = setTimeout(() => {
        if (kept === entry) dropKept();
      }, KEEP_MS);
    },
  };
}
