// SPDX-License-Identifier: Apache-2.0
/** OCR: render → recognise → invisible text layer. */
import type { PdfDocument, Rotation } from '../pdfium/document';
import { pageHasText } from '../pdfium/page-content';
import { ensureFontsForText } from '../fonts/fallback';
import { createOcrRenderer, type OcrRenderer } from './rasterClient';
import {
  createOcrWorker,
  nativeWorkerMbFor,
  ocrPoolSize,
  OcrPool,
  recognizeBestOrientation,
  type OcrAssets,
  type OcrPass,
  type OcrRaster,
  type OcrWorker,
} from '@gladoffice/ocr';
import { addInvisibleText } from './textLayer';
import { ocrScale } from './raster';

export { type OcrAssets } from '@gladoffice/ocr';
export { pageHasText } from '../pdfium/page-content';
export { createOcrRenderer, workerOcrRenderer, type OcrRenderer } from './rasterClient';

export interface OcrOptions {
  langs?: string[];
  /** Render resolution for recognition (default 300). */
  dpi?: number;
  /** Leave pages alone when they already carry text (default true). */
  skipPagesWithText?: boolean;
  /** Words below this confidence (0..100) are dropped (default 30). */
  minConfidence?: number;
  /** A page that reads worse than this (`passScore`, 0..100) gets no text (default 0). */
  minScore?: number;
  /** Try the other three orientations when the first pass reads poorly (default true). */
  detectOrientation?: boolean;
  assets?: OcrAssets;
  /** Renders the pages (the caller keeps and disposes it); default a PDFium worker for this run. */
  renderer?: OcrRenderer;
  /** Keep the Tesseract workers for the next run (the editor; `KEEP_MS` idle, one language set). */
  keepWorker?: boolean;
  /** At most this many Tesseract workers (default `ocrPoolSize`, docs/spec/native-compute.md). */
  workers?: number;
  /** Called before each page is recognized; throw to stop (the document is a working copy). */
  beforePage?: () => void;
  /** Stops every worker at once (the busy overlay's Cancel). */
  signal?: AbortSignal;
  onProgress?: (p: {
    page: number;
    done: number;
    total: number;
    status: string;
    progress: number;
  }) => void;
}

export interface OcrResult {
  pagesProcessed: number;
  pagesSkipped: number;
  /** pages that could not be read, left without text */
  pagesFailed: number;
  words: number;
}

/**
 * Run OCR over `pages` and add invisible text. The document is modified in place (not
 * saved). Pages are read on several workers and their text added in page order.
 */
export async function ocrPages(
  doc: PdfDocument,
  pages: number[],
  opts: OcrOptions = {},
): Promise<OcrResult> {
  const langs = opts.langs?.length ? opts.langs : ['eng'];
  const dpi = opts.dpi ?? 300;
  const minConfidence = opts.minConfidence ?? 30;
  const result: OcrResult = { pagesProcessed: 0, pagesSkipped: 0, pagesFailed: 0, words: 0 };
  const todo = pages.filter((i) => {
    if ((opts.skipPagesWithText ?? true) && pageHasText(doc, i)) {
      result.pagesSkipped++;
      return false;
    }
    return true;
  });
  if (!todo.length) return result;
  let done = 0;
  const report = (page: number, status: string, progress: number) =>
    opts.onProgress?.({ page, done, total: todo.length, status, progress });
  const keep = opts.keepWorker ?? false;
  const pool = ocrPool(langs, opts.assets, keep);
  let firstError: unknown;
  let renderer: OcrRenderer | undefined;
  // a cancelled or failed run draws nothing more ahead
  let running = true;
  const stop = () => (running = false);
  opts.signal?.addEventListener('abort', stop);
  try {
    renderer = opts.renderer ?? (await createOcrRenderer(doc));
    const render = renderer;
    const workerMb = (await nativeWorkerMbFor(langs)) ?? undefined;
    const size =
      opts.workers ?? ocrPoolSize(todo.length, largestDrawing(doc, todo, dpi), undefined, workerMb);
    // upright drawings made ahead (native-compute.md, Multi-core OCR: Drawing ahead)
    const drawn = new Map<number, Promise<OcrRaster>>();
    const drawErrors = new WeakSet<object>();
    const draw = (index: number) => {
      let raster = drawn.get(index);
      if (!raster) {
        if (!running) throw new Error('OCR stopped');
        raster = render.render(todo[index]!, dpi, 0);
        raster.catch(() => {});
        drawn.set(index, raster);
      }
      return raster;
    };
    await pool.run<OcrPass>({
      count: todo.length,
      size,
      signal: opts.signal,
      beforeTask: opts.beforePage,
      onProgress: (index, p) => report(todo[index]!, p.status, p.progress),
      task(worker, index) {
        const upright = draw(index);
        drawn.delete(index);
        // after its own page, so the drawing queue keeps page order
        const ahead = index + size;
        if (ahead < todo.length) void upright.finally(() => running && draw(ahead)).catch(() => {});
        const drawing = (rotation: Rotation) =>
          (rotation ? render.render(todo[index]!, dpi, rotation) : upright).catch((error) => {
            if (error && typeof error === 'object') drawErrors.add(error);
            throw error;
          });
        return recognizeBestOrientation(
          worker,
          drawing,
          opts.detectOrientation ?? true,
          undefined,
          minConfidence,
        );
      },
      // a page that could not be drawn fails alone; its worker is fine
      pageOnly: (error) => !!error && typeof error === 'object' && drawErrors.has(error),
      async deliver(index, outcome) {
        const page = todo[index]!;
        try {
          if ('error' in outcome) throw outcome.error;
          const best = outcome.value;
          const words = best.score < (opts.minScore ?? 0) ? [] : best.words;
          // without a font (another script, no connection) the text needs none: glyphless.ts
          await ensureFontsForText(
            words
              .filter((w) => w.confidence >= minConfidence)
              .map((w) => w.text)
              .join(' '),
          ).catch(() => {});
          // cancelled while a font loaded: the working copy may be gone
          if (!running) return;
          result.words += addInvisibleText(
            doc,
            page,
            words,
            { width: best.width, height: best.height, rotation: best.rotation },
            minConfidence,
          );
          result.pagesProcessed++;
        } catch (error) {
          firstError ??= error;
          result.pagesFailed++;
        }
        done++;
        report(page, 'page done', 1);
      },
    });
  } catch (error) {
    if (kept?.pool === pool) kept = null;
    throw error;
  } finally {
    stop();
    opts.signal?.removeEventListener('abort', stop);
    if (renderer !== opts.renderer) renderer?.dispose();
  }
  if (!result.pagesProcessed && result.pagesFailed) {
    if (kept?.pool === pool) dropKept();
    throw firstError;
  }
  return result;
}

/** Megapixels of the largest page drawing, as `rasterizeForOcr` sizes it. */
function largestDrawing(doc: PdfDocument, pages: number[], dpi: number): number {
  let most = 0;
  for (const page of pages) {
    const { width, height } = doc.pageInfo(page);
    const scale = ocrScale(width, height, dpi);
    most = Math.max(most, width * height * scale * scale);
  }
  return most / 1e6;
}

/** How long kept Tesseract workers wait for the next run. */
const KEEP_MS = 120_000;

let kept: { key: string; pool: OcrPool<OcrWorker> } | null = null;

function dropKept(): void {
  kept?.pool.dispose();
  kept = null;
}

/**
 * The Tesseract workers for one run: a pool of its own, or with `keep` the one kept from
 * the last run with the same languages (another set replaces it). A run that fails or is
 * cancelled ends its workers; a kept pool ends them after `KEEP_MS` idle.
 */
function ocrPool(
  langs: string[],
  assets: OcrAssets | undefined,
  keep: boolean,
): OcrPool<OcrWorker> {
  const create = (report: Parameters<typeof createOcrWorker>[2]) =>
    createOcrWorker(langs, assets, report);
  if (!keep) return new OcrPool(create, null);
  const key = JSON.stringify([langs, assets ?? {}]);
  if (kept?.key !== key) dropKept();
  if (!kept) {
    const entry = {
      key,
      pool: new OcrPool<OcrWorker>(create, KEEP_MS, () => {
        if (kept === entry) kept = null;
      }),
    };
    kept = entry;
  }
  return kept.pool;
}
