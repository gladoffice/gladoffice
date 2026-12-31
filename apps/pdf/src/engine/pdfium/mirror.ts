// SPDX-License-Identifier: Apache-2.0
/**
 * The PDFium worker's side (docs/spec/editors/pdf.md, PDFium off the page thread): read-only
 * copies of documents opened from bytes, in named slots, that render pages, search them and
 * rasterize them for OCR; and operations by name on bytes of their own. Nothing here edits a
 * document in a slot; the page's own PDFium instance stays the document of record. Kept apart from the worker shell so tests run it in Node.
 */
import { readAccessibility, type PdfAccessibility } from './accessibility';
import { PdfDocument, type Rotation } from './document';
import { configurePdfium, type PdfiumSource } from './module';
import { renderPage, type RenderedBitmap } from './render';
import { searchPage, type SearchHit } from './textsel';
import { rasterizeForOcr, type OcrRaster } from '../ocr/raster';
import type { OperationCall } from '../../app/document/operations';
import type { CleanCopy } from '../pdfdoc/clean-copy';
import type { RedactedTexts } from '../pdfdoc/page-tools-redaction';
import type { PdfTexts, WrittenTexts } from '../translate';

export interface SearchOptions {
  matchCase?: boolean;
  wholeWord?: boolean;
}

export type MirrorRequest =
  | {
      type: 'open';
      slot: string;
      bytes: Uint8Array;
      password?: string;
      source: PdfiumSource;
    }
  | { type: 'close'; slot: string }
  | {
      type: 'render';
      slot: string;
      page: number;
      scale: number;
      rotation?: Rotation;
      annotations?: boolean;
      forms?: boolean;
    }
  | { type: 'search'; slot: string; page: number; query: string; options: SearchOptions }
  | { type: 'accessibility'; slot: string }
  | { type: 'ocrRaster'; slot: string; page: number; dpi: number; rotation: Rotation }
  | ({ type: 'run' } & OperationCall);

export type MirrorResult =
  | null
  | RenderedBitmap
  | SearchHit[]
  | PdfAccessibility
  | OcrRaster
  | Uint8Array
  | RedactedTexts
  | CleanCopy
  | PdfTexts
  | WrittenTexts;

interface MirrorReply {
  value: MirrorResult;
  transfer: Transferable[];
}

/** One worker's documents; `handle` answers one request at a time (the caller serializes). */
export function createMirror(progress?: () => void): {
  handle(request: MirrorRequest): Promise<MirrorReply>;
  dispose(): void;
} {
  const docs = new Map<string, PdfDocument>();
  const docOf = (slot: string): PdfDocument => {
    const doc = docs.get(slot);
    if (!doc) throw new Error(`No document is open in ${slot}`);
    return doc;
  };
  const close = (slot: string) => {
    docs.get(slot)?.dispose();
    docs.delete(slot);
  };
  return {
    async handle(request) {
      switch (request.type) {
        case 'open': {
          configurePdfium(request.source);
          close(request.slot);
          docs.set(request.slot, await PdfDocument.open(request.bytes, request.password));
          return { value: null, transfer: [] };
        }
        case 'close':
          close(request.slot);
          return { value: null, transfer: [] };
        case 'render': {
          const doc = docOf(request.slot);
          try {
            const bitmap = renderPage(doc, request.page, request);
            return { value: bitmap, transfer: [bitmap.data.buffer] };
          } finally {
            // a mirror holds no page between requests: memory stays at one page
            doc.releasePage(request.page);
          }
        }
        case 'search': {
          const doc = docOf(request.slot);
          try {
            return {
              value: searchPage(doc, request.page, request.query, request.options),
              transfer: [],
            };
          } finally {
            doc.releasePage(request.page);
          }
        }
        case 'accessibility':
          return { value: readAccessibility(docOf(request.slot)), transfer: [] };
        case 'ocrRaster': {
          const doc = docOf(request.slot);
          try {
            const raster = await rasterizeForOcr(doc, request.page, request.dpi, request.rotation);
            return { value: raster, transfer: [raster.png.buffer as ArrayBuffer] };
          } finally {
            doc.releasePage(request.page);
          }
        }
        case 'run': {
          const { operate } = await import('../../app/document/operations');
          const value = await operate(request, progress);
          if ('notRead' in value) return { value, transfer: [] };
          const { buffer } = value instanceof Uint8Array ? value : value.bytes;
          return { value, transfer: [buffer as ArrayBuffer] };
        }
      }
    },
    dispose() {
      for (const slot of [...docs.keys()]) close(slot);
    },
  };
}
