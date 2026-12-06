// SPDX-License-Identifier: Apache-2.0
/**
 * The Convert tab's page pictures and text, and Images → PDF, on a file's bytes without the
 * editor (docs/spec/conversions.md, Headless exports, PDF editor): the engine functions its
 * buttons run (`renderPages`, `documentText`, `imagesToPdf`).
 */
import { renderPages } from '../engine/convert/pdfToImages';
import { documentText } from '../engine/convert/text';
import { PdfError } from '../engine/errors';
import { PdfDocument } from '../engine/pdfium/document';
import { userPermissions } from '../engine/pdfium/security';

export { imagesToPdf, jpegSize, type ImageInput } from '../engine/convert/imagesToPdf';
export { encodeRgbaAsPng } from '../engine/text/util/externalImageEdit';

/** One page drawn: its RGBA pixels. */
export interface PagePixels {
  pageIndex: number;
  width: number;
  height: number;
  rgba: Uint8Array;
}

/**
 * A PDF opened for an export of its content (pictures, text, other formats, its pages in
 * another PDF), refused as the editor refuses it without the copy permission. Every headless
 * path that copies a PDF's content out opens it here.
 */
export async function openPdfForExport(bytes: Uint8Array, password?: string): Promise<PdfDocument> {
  const doc = await PdfDocument.open(bytes, password);
  if (userPermissions(doc).copy) return doc;
  doc.dispose();
  throw new PdfError(
    'UNSUPPORTED',
    "The PDF's permissions do not allow copying its content: the owner password is required",
  );
}

async function withDocument<T>(
  bytes: Uint8Array,
  password: string | undefined,
  fn: (doc: PdfDocument) => Promise<T> | T,
): Promise<T> {
  const doc = await openPdfForExport(bytes, password);
  try {
    return await fn(doc);
  } finally {
    doc.dispose();
  }
}

/** Every page drawn at `dpi`, in order, handed to `onPage` (the caller encodes it). */
export function pdfPagePixels(
  bytes: Uint8Array,
  dpi: number,
  onPage: (page: PagePixels) => Promise<void> | void,
  options: { password?: string; onProgress?: (done: number, total: number) => void } = {},
): Promise<number> {
  return withDocument(bytes, options.password, async (doc) => {
    const pages = Array.from({ length: doc.pageCount }, (_, index) => index);
    await renderPages(
      doc,
      pages,
      dpi,
      (p) =>
        onPage({
          ...p,
          rgba: new Uint8Array(p.rgba.buffer, p.rgba.byteOffset, p.rgba.byteLength),
        }),
      options.onProgress,
    );
    return pages.length;
  });
}

/** The text of every page, pages split by a form feed (Convert › To Text). */
export function pdfDocumentText(bytes: Uint8Array, password?: string): Promise<string> {
  return withDocument(bytes, password, (doc) => documentText(doc));
}
