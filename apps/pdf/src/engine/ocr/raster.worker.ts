// SPDX-License-Identifier: Apache-2.0
import { PdfDocument, type Rotation } from '../pdfium/document';
import { configurePdfium, type PdfiumSource } from '../pdfium/module';
import { rasterizeForOcr } from './raster';

type Request = { id: number } & (
  | { type: 'open'; bytes: Uint8Array; source: PdfiumSource }
  | { type: 'render'; page: number; dpi: number; rotation: Rotation }
);
const host = globalThis as unknown as {
  onmessage: (event: MessageEvent<Request>) => void;
  postMessage(value: unknown, transfer?: Transferable[]): void;
};
let doc: PdfDocument | null = null;
host.onmessage = async ({ data }) => {
  try {
    if (data.type === 'open') {
      configurePdfium(data.source);
      doc?.dispose();
      doc = await PdfDocument.open(data.bytes);
      host.postMessage({ id: data.id });
    } else {
      if (!doc) throw new Error('OCR renderer is not ready');
      const raster = await rasterizeForOcr(doc, data.page, data.dpi, data.rotation);
      doc.releasePage(data.page);
      host.postMessage({ id: data.id, raster }, [raster.png.buffer as ArrayBuffer]);
    }
  } catch (error) {
    host.postMessage({
      id: data.id,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
