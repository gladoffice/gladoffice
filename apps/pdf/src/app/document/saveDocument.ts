// SPDX-License-Identifier: Apache-2.0
import { finishSave, type RawSave } from '../../engine/pdfdoc/finish-save';
import type { PdfDocument } from '../../engine/pdfium/document';
import { countSignatures } from '../../engine/pdfium/signatures';

/** True when the document carries at least one digital signature. */
export function isSigned(doc: PdfDocument): boolean {
  try {
    return countSignatures(doc) > 0;
  } catch {
    return false;
  }
}

/**
 * Serialise for saving: a full rewrite normally, an incremental update when
 * the document is signed (a rewrite would break the signatures).
 */
export function saveDocument(doc: PdfDocument): Uint8Array {
  return finishSave(rawDocument(doc));
}

/** The part of `saveDocument` that needs PDFium. */
export const rawDocument = (doc: PdfDocument): RawSave =>
  doc.rawSave({ incremental: isSigned(doc) });
