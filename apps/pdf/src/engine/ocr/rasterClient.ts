// SPDX-License-Identifier: Apache-2.0
import type { PdfDocument, Rotation } from '../pdfium/document';
import { pdfiumSource } from '../pdfium/module';
import { rasterizeForOcr, type OcrRaster } from './raster';

export interface OcrRenderer {
  render(page: number, dpi: number, rotation: Rotation): Promise<OcrRaster>;
  dispose(): void;
}

/** Browsers render and encode in their own PDFium instance, off the UI thread. */
export async function createOcrRenderer(doc: PdfDocument): Promise<OcrRenderer> {
  // Node callers already run outside the browser UI and have no Web Worker.
  if (typeof Worker === 'undefined')
    return {
      render: (page, dpi, rotation) => rasterizeForOcr(doc, page, dpi, rotation),
      dispose() {},
    };
  const worker = new Worker(new URL('./raster.worker.ts', import.meta.url), { type: 'module' });
  let serial = 0;
  let closed = false;
  const requests = new Map<
    number,
    { resolve: (value: OcrRaster) => void; reject: (error: Error) => void }
  >();
  const dispose = (error = new Error('OCR renderer closed')) => {
    closed = true;
    worker.terminate();
    for (const pending of requests.values()) pending.reject(error);
    requests.clear();
  };
  worker.onmessage = ({
    data,
  }: MessageEvent<{ id: number; raster: OcrRaster; error?: string }>) => {
    const pending = requests.get(data.id);
    if (!pending) return;
    requests.delete(data.id);
    if (data.error) pending.reject(new Error(data.error));
    else pending.resolve(data.raster);
  };
  worker.onerror = (event) => dispose(new Error(event.message || 'OCR rendering worker failed'));
  worker.onmessageerror = () => dispose(new Error('Cannot read OCR renderer response'));
  const call = (message: object, transfer: Transferable[] = []) =>
    new Promise<OcrRaster>((resolve, reject) => {
      if (closed) {
        reject(new Error('OCR renderer closed'));
        return;
      }
      const id = ++serial;
      requests.set(id, { resolve, reject });
      try {
        worker.postMessage({ ...message, id }, transfer);
      } catch (error) {
        requests.delete(id);
        reject(error);
      }
    });
  try {
    // The worker only receives an in-memory copy; nothing is sent off-device.
    const bytes = doc.saveWithoutSecurity();
    await call({ type: 'open', bytes, source: pdfiumSource() }, [bytes.buffer as ArrayBuffer]);
    return {
      render: (page, dpi, rotation) => call({ type: 'render', page, dpi, rotation }),
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
