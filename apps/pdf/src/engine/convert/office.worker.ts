// SPDX-License-Identifier: Apache-2.0
/**
 * PDF → Word / PowerPoint / Excel in the browser, off the UI thread, through
 * the pdf2docx engine. The worker loads the editor's own PDFium WASM file (the
 * same URL), so the build ships one PDFium binary for viewing and converting.
 */
// first: workers this worker starts (OCR, raster) meet the default Trusted Types policy
import '@gladoffice/platform/trusted-types-default';
import {
  convertPdfToDocx,
  convertPdfToPptx,
  convertPdfToXlsx,
  type PdfiumModule,
} from '@gladoffice/pdf2docx';
import { configurePdfium, getPdfium, type PdfiumSource } from '../pdfium/module';
import type { OfficeConversion, OfficeTarget } from './office';
import type { OcrAssets } from '../ocr';

export interface OfficeRequest {
  bytes: Uint8Array;
  target: OfficeTarget;
  source: PdfiumSource;
  ocr?: {
    assets: OcrAssets;
    langs?: string[];
    baseUrl: string;
    largePort?: MessagePort | undefined;
  };
}

export type OfficeResponse =
  | { type: 'progress'; page: number; total: number }
  | ({ type: 'done' } & OfficeConversion)
  | { type: 'error'; message: string };

const host = globalThis as unknown as {
  onmessage: (event: MessageEvent<OfficeRequest>) => void;
  postMessage(value: OfficeResponse, transfer?: Transferable[]): void;
};

// The engine reads optional debug switches from process.env, which workers lack.
(globalThis as { process?: { env: Record<string, string | undefined> } }).process ??= { env: {} };

host.onmessage = async ({ data }) => {
  try {
    configurePdfium(data.source);
    const pdfium = (await getPdfium()).pdfium as unknown as PdfiumModule;
    const options = {
      pdfium,
      onProgress: (page: number, total: number) =>
        host.postMessage({ type: 'progress', page, total }),
    };
    let bytes = await (await import('./text')).withShownFields(data.bytes);
    if (data.ocr) {
      const [{ prepareOfficePdf }, { configureFonts }, { largeThrough }] = await Promise.all([
        import('./officeOcr'),
        import('../../web/fonts'),
        import('@gladoffice/ocr/large-port'),
      ]);
      const { largePort, ...ocr } = data.ocr;
      const assets = {
        ...ocr.assets,
        ...(largePort && { large: largeThrough(largePort) }),
      };
      configureFonts(undefined, data.ocr.baseUrl);
      bytes = await prepareOfficePdf(bytes, {
        ...ocr,
        assets,
        onProgress: options.onProgress,
      });
    }
    const result =
      data.target === 'docx'
        ? await convertPdfToDocx(bytes, options).then((r) => ({ ...r, bytes: r.docx }))
        : data.target === 'pptx'
          ? await convertPdfToPptx(bytes, options).then((r) => ({ ...r, bytes: r.pptx }))
          : await convertPdfToXlsx(bytes, options).then((r) => ({ ...r, bytes: r.xlsx }));
    const asPictures = result.pageResults.flatMap(({ page, status }) =>
      status === 'scanned' || status === 'degraded' ? [page] : [],
    );
    host.postMessage(
      { type: 'done', bytes: result.bytes, scanned: result.scannedDocument, asPictures },
      [result.bytes.buffer as ArrayBuffer],
    );
  } catch (error) {
    host.postMessage({
      type: 'error',
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
