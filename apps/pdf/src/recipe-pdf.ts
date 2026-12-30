// SPDX-License-Identifier: Apache-2.0
/**
 * A batch recipe's PDF steps in the shell page (docs/spec/conversions.md, 10.9):
 * `@gladoffice/pdf/recipe-pdf` for Batch convert, as picture-pdf.ts is; its types are in
 * recipe-pdf-api.d.ts, since the shell does not compile this app.
 */
import pdfiumWasmUrl from '@embedpdf/pdfium/pdfium.wasm?url';
import latin from '../assets/fonts/NotoSans-Regular.ttf?url';
import rareHan from '../assets/fonts/RareHan.ttf.gz?url';
import { configureFallbackFonts } from './engine/fonts/fallback';
import { configurePdfium, pdfiumSource } from './engine/pdfium/module';
import { encodeJpegInBrowser } from './engine/text/util/jpegEncoder';
import { runPdfSteps } from './headless/recipe';
import type * as api from './recipe-pdf-api';

const absolute = (url: string) => new URL(url, document.baseURI).href;

export const recipePdf: typeof api.recipePdf = async (bytes, steps, signal) => {
  const source = pdfiumSource();
  if (!source.wasmUrl && !source.wasmBinary) configurePdfium({ wasmUrl: absolute(pdfiumWasmUrl) });
  configureFallbackFonts({ url: absolute(latin) }, { url: absolute(rareHan) });
  return runPdfSteps(bytes, steps, {
    signal,
    // no recipe step names another file
    readFile: () => Promise.reject(new Error('a recipe reads no other file')),
    encodeJpeg: encodeJpegInBrowser,
    ocrAssets: async () => (await import('@gladoffice/ocr/browser-assets')).browserOcrAssets(),
  });
};
