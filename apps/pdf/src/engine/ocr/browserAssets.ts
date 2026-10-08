// SPDX-License-Identifier: Apache-2.0
/**
 * tesseract.js files served from our own origin. Imported lazily by the OCR
 * action so opening the editor never downloads the 4 MB recognition core.
 * Every target browser has WebAssembly SIMD, so one core build is shipped.
 * The language files keep fixed names under pdf/tessdata (see vite.gladoffice.ts).
 */
import workerPath from 'tesseract.js/dist/worker.min.js?url';
import corePath from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url';
import type { OcrAssets } from './worker';

export function browserOcrAssets(): OcrAssets {
  const absolute = (url: string) => new URL(url, document.baseURI).href;
  return {
    workerPath: absolute(workerPath),
    corePath: absolute(corePath),
    langPath: absolute('pdf/tessdata'),
  };
}
