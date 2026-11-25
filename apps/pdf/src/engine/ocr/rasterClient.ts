// SPDX-License-Identifier: Apache-2.0
import type { PdfDocument, Rotation } from '../pdfium/document';
import { pdfiumSource } from '../pdfium/module';
import { createPdfiumWorker, type PdfiumWorker } from '../pdfium/worker-client';
import { rasterizeForOcr, type OcrRaster } from './raster';

export interface OcrRenderer {
  render(page: number, dpi: number, rotation: Rotation): Promise<OcrRaster>;
  dispose(): void;
}

/** The worker's slot for a copy made for OCR. */
const OCR_SLOT = 'ocr';

/** Pages of a copy already open in `worker`'s `slot`, rendered and encoded there. */
export function workerOcrRenderer(
  worker: PdfiumWorker,
  slot: string,
  dispose = () => {},
): OcrRenderer {
  return {
    render: (page, dpi, rotation) =>
      worker.call<OcrRaster>({ type: 'ocrRaster', slot, page, dpi, rotation }),
    dispose,
  };
}

/**
 * Browsers render and encode in a PDFium worker, off the UI thread: `shared` when given
 * (the editor's warm one, `pageMirror.ts`), else one started for this run.
 */
export async function createOcrRenderer(
  doc: PdfDocument,
  shared?: PdfiumWorker | null,
): Promise<OcrRenderer> {
  const worker = shared?.alive ? shared : createPdfiumWorker();
  // Node callers already run outside the browser UI and have no Web Worker.
  if (!worker)
    return {
      render: (page, dpi, rotation) => rasterizeForOcr(doc, page, dpi, rotation),
      dispose() {},
    };
  const own = worker !== shared;
  const dispose = () => {
    if (own) worker.dispose();
    else void worker.call({ type: 'close', slot: OCR_SLOT }).catch(() => {});
  };
  try {
    // The worker only receives an in-memory copy; nothing is sent off-device.
    const bytes = doc.saveWithoutSecurity();
    await worker.call({ type: 'open', slot: OCR_SLOT, bytes, source: pdfiumSource() }, [
      bytes.buffer as ArrayBuffer,
    ]);
    return workerOcrRenderer(worker, OCR_SLOT, dispose);
  } catch (error) {
    dispose();
    throw error;
  }
}
