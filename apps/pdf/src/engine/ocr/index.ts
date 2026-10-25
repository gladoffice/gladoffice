// SPDX-License-Identifier: Apache-2.0
/** OCR: render → recognise → invisible text layer. */
import type { PdfDocument } from '../pdfium/document';
import { extractPageText } from '../pdfium/text';
import { ensureFallbackFontBytes } from '../pdfium/objects';
import { createOcrRenderer, type OcrRenderer } from './rasterClient';
import { createOcrWorker, recognizeImage, type OcrAssets, type OcrProgress } from './worker';
import { addInvisibleText, type ImageRotation } from './textLayer';
import type { Worker } from 'tesseract.js';

export { OCR_LANGUAGES } from './languages';
export { type OcrAssets, type OcrProgress, type OcrWord } from './worker';
export { addInvisibleText, type ImageRotation } from './textLayer';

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

export interface OcrResult {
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

interface Pass {
  rotation: ImageRotation;
  width: number;
  height: number;
  words: Awaited<ReturnType<typeof recognizeImage>>;
  score: number;
}

async function recognizeAt(
  worker: Worker,
  renderer: OcrRenderer,
  pageIndex: number,
  dpi: number,
  rotation: ImageRotation,
): Promise<Pass> {
  const { png, width, height } = await renderer.render(pageIndex, dpi, rotation);
  const words = await recognizeImage(worker, png);
  const good = words.filter((w) => w.confidence >= 30 && /[\p{L}\p{N}]{2,}/u.test(w.text));
  const mean = good.length ? good.reduce((s, w) => s + w.confidence, 0) / good.length : 0;
  return { rotation, width, height, words, score: mean * Math.min(1, good.length / 5) };
}

/**
 * Recognise the page as displayed; when that reads poorly (sideways scans),
 * try the other orientations and keep the most confident one.
 */
async function recognizeBestOrientation(
  worker: Worker,
  renderer: OcrRenderer,
  pageIndex: number,
  dpi: number,
  detect: boolean,
): Promise<Pass> {
  let best = await recognizeAt(worker, renderer, pageIndex, dpi, 0);
  if (!detect || best.score >= 60) return best;
  for (const r of [1, 3, 2] as ImageRotation[]) {
    const pass = await recognizeAt(worker, renderer, pageIndex, dpi, r);
    if (pass.score > best.score) best = pass;
    if (best.score >= 75) break;
  }
  return best;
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
  const worker = await createOcrWorker(langs, opts.assets, report);
  let renderer: OcrRenderer | undefined;
  try {
    renderer = await createOcrRenderer(doc);
    for (const i of todo) {
      opts.beforePage?.();
      current = i;
      const best = await recognizeBestOrientation(
        worker,
        renderer,
        i,
        dpi,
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
  } finally {
    renderer?.dispose();
    await worker.terminate();
  }
  return result;
}
