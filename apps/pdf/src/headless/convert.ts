// SPDX-License-Identifier: Apache-2.0
/**
 * The Convert tab's page pictures and text, and Images → PDF, on a file's bytes without the
 * editor (docs/spec/conversions.md, Headless exports, PDF editor): the engine functions its
 * buttons run (`renderPages`, `documentText`, `imagesToPdf`).
 */
import { renderPages } from '../engine/convert/pdfToImages';
import { documentText } from '../engine/convert/text';
import { annotTypeName, readAnnotations } from '../engine/pdfium/annots';
import { PdfDocument } from '../engine/pdfium/document';
import { allFields, FIELD } from '../engine/pdfium/forms';
import { scannedPages } from '../engine/pdfium/page-content';
import { assertCopyAllowed } from '../engine/pdfium/security';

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
  try {
    assertCopyAllowed(doc);
  } catch (err) {
    doc.dispose();
    throw err;
  }
  return doc;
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

/**
 * What a conversion to Office drops (conversions.md, What a PDF conversion loses): the review
 * annotations by type, and the form fields, whose values lose their names.
 */
export function pdfConversionLosses(
  bytes: Uint8Array,
  password?: string,
): Promise<{ annotations: Record<string, number>; fields: number; choices: number }> {
  return withDocument(bytes, password, (doc) => {
    const annotations: Record<string, number> = {};
    for (let index = 0; index < doc.pageCount; index++)
      for (const { subtype } of readAnnotations(doc, index)) {
        const name = annotTypeName(subtype);
        annotations[name] = (annotations[name] ?? 0) + 1;
      }
    const all = allFields(doc).map(({ field }) => field);
    const names = (list: typeof all) => new Set(list.map((field) => field.name)).size;
    // the converter keeps text, check box and radio values (pdf2docx's widget extract); a
    // dropdown's or list's choice is lost; buttons and signatures hold no value to keep
    const of = (...types: number[]) => names(all.filter((field) => types.includes(field.type)));
    return {
      annotations,
      fields: of(FIELD.TEXTFIELD, FIELD.CHECKBOX, FIELD.RADIOBUTTON),
      choices: of(FIELD.COMBOBOX, FIELD.LISTBOX),
    };
  });
}

/** Whether Convert recognizes any page before an Office or text export (pdf-office-ocr.md). */
export async function pdfHasScannedPages(bytes: Uint8Array, password?: string): Promise<boolean> {
  const doc = await PdfDocument.open(bytes, password);
  try {
    return scannedPages(doc).length > 0;
  } finally {
    doc.dispose();
  }
}

/** The text of every page, pages split by a form feed (Convert › To Text). */
export function pdfDocumentText(bytes: Uint8Array, password?: string): Promise<string> {
  return withDocument(bytes, password, (doc) => documentText(doc));
}
