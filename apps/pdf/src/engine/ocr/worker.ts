// SPDX-License-Identifier: Apache-2.0
/** tesseract.js driver: PNG in, word boxes out. */
import { createWorker, OEM, type Worker } from 'tesseract.js';

export interface OcrWord {
  text: string;
  /** Pixel box in the recognised image (origin top-left). */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  confidence: number;
}

export interface OcrProgress {
  status: string;
  /** 0..1 */
  progress: number;
}

export interface OcrAssets {
  /** URL of tesseract.js's worker.min.js (browser only). */
  workerPath?: string;
  /** URL of the tesseract-core*.wasm.js build (browser only). */
  corePath?: string;
  /** Directory (URL or path) holding `<lang>.traineddata.gz` for every language below. */
  langPath?: string;
  /** tesseract.js's own cache of the language data: `none` skips it (Node's disk, a browser's IndexedDB). */
  cacheMethod?: string;
}

export async function createOcrWorker(
  langs: string[],
  assets: OcrAssets = {},
  onProgress?: (p: OcrProgress) => void,
): Promise<Worker> {
  if (!assets.langPath) throw new Error('OCR language data path is not configured');
  const options: Record<string, unknown> = {
    gzip: true,
    langPath: assets.langPath,
    logger: (msg: { status: string; progress: number }) =>
      onProgress?.({ status: msg.status, progress: msg.progress }),
  };
  if (assets.workerPath) options.workerPath = assets.workerPath;
  if (assets.corePath) options.corePath = assets.corePath;
  if (assets.cacheMethod) options.cacheMethod = assets.cacheMethod;
  return createWorker(langs, OEM.LSTM_ONLY, options);
}

function imageInput(png: Uint8Array): Blob | Buffer {
  if (typeof process === 'undefined' || !process.versions?.node)
    return new Blob([png as BlobPart], { type: 'image/png' });
  return Buffer.from(png.buffer, png.byteOffset, png.byteLength);
}

/** Recognise a PNG image and return its words. */
export async function recognizeImage(worker: Worker, png: Uint8Array): Promise<OcrWord[]> {
  const { data } = await worker.recognize(
    imageInput(png) as never,
    {},
    { blocks: true, text: false },
  );
  const words: OcrWord[] = [];
  for (const block of data.blocks ?? []) {
    for (const para of block.paragraphs) {
      for (const line of para.lines) {
        for (const w of line.words) {
          const text = w.text.trim();
          if (!text) continue;
          words.push({
            text,
            x0: w.bbox.x0,
            y0: w.bbox.y0,
            x1: w.bbox.x1,
            y1: w.bbox.y1,
            confidence: w.confidence,
          });
        }
      }
    }
  }
  return words;
}
