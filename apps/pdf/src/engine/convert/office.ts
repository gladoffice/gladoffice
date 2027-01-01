// SPDX-License-Identifier: Apache-2.0
/** Browser conversion of a PDF to an Office file; the work runs in office.worker.ts. */
import { pdfiumSource } from '../pdfium/module';
import type { OfficeRequest, OfficeResponse } from './office.worker';
import { browserOcrAssets } from '@gladoffice/ocr/browser-assets';
import { serveLarge } from '@gladoffice/ocr/large-port';

export type OfficeTarget = 'docx' | 'pptx' | 'xlsx';

export interface OfficeConversionOptions {
  signal?: AbortSignal;
  onProgress?: (page: number, total: number) => void;
  ocrLangs?: string[];
}

export interface OfficeConversion {
  bytes: Uint8Array;
  /** Most pages are scans: they come out as page images, not editable text. */
  scanned: boolean;
  /** One-based pages that could not be rebuilt: images in Word and PowerPoint, left out of Excel. */
  asPictures: number[];
}

/** `bytes` must be an unencrypted PDF (see PdfDocument.saveWithoutSecurity); it is transferred. */
export function pdfToOffice(
  bytes: Uint8Array,
  target: OfficeTarget,
  options: OfficeConversionOptions = {},
): Promise<OfficeConversion> {
  return new Promise((resolve, reject) => {
    options.signal?.throwIfAborted();
    const worker = new Worker(new URL('./office.worker.ts', import.meta.url), { type: 'module' });
    const { large, ...assets } = browserOcrAssets();
    // the desktop app's large OCR model is the page's; the worker reaches it through a port
    const channel = large && target !== 'xlsx' ? new MessageChannel() : undefined;
    const endLarge = channel && serveLarge(channel.port1, large!);
    const finish = () => {
      worker.terminate();
      endLarge?.();
      options.signal?.removeEventListener('abort', abort);
    };
    const abort = () => {
      finish();
      reject(new DOMException('Conversion cancelled', 'AbortError'));
    };
    options.signal?.addEventListener('abort', abort, { once: true });
    worker.onmessage = ({ data }: MessageEvent<OfficeResponse>) => {
      if (data.type === 'progress') options.onProgress?.(data.page, data.total);
      else {
        finish();
        if (data.type === 'done') resolve(data);
        else reject(new Error(data.message));
      }
    };
    worker.onerror = (event) => {
      finish();
      reject(new Error(event.message || 'The conversion worker failed'));
    };
    const request: OfficeRequest = {
      bytes,
      target,
      source: pdfiumSource(),
      ocr:
        target === 'xlsx'
          ? undefined
          : {
              assets,
              largePort: channel?.port2,
              langs: options.ocrLangs,
              baseUrl: document.baseURI,
            },
    };
    worker.postMessage(request, [bytes.buffer as ArrayBuffer, ...(channel ? [channel.port2] : [])]);
  });
}
