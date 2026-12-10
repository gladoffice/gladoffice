// SPDX-License-Identifier: Apache-2.0
// OCR's pages drawn by the desktop's native PDFium (docs/spec/native-compute.md, PDF
// rendering); loaded with OCR, never in the opening.
import { withNativeFallback } from '@gladoffice/platform/native-compute';
import type { PdfDocument } from '@/engine/pdfium/document';
import type { OcrRenderer } from '@/engine/ocr';
import { ocrPageScale } from '@/engine/ocr/raster';
import { renderNativeOcrPage, type NativeCopy } from './nativePages';

/** Draws with `copy` at the scale `rasterizeForOcr` uses for `doc`; `wasm` on any failure. */
export function nativeOcrRenderer(
  copy: NativeCopy,
  doc: PdfDocument,
  wasm: OcrRenderer,
): OcrRenderer {
  return {
    render: (page, dpi, rotation) =>
      withNativeFallback(
        () => renderNativeOcrPage(copy, page, ocrPageScale(doc, page, dpi), rotation),
        () => wasm.render(page, dpi, rotation),
        'PDF page rendering',
      ),
    dispose: () => wasm.dispose(),
  };
}
