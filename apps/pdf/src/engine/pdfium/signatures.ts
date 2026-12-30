// SPDX-License-Identifier: Apache-2.0
/** What PDFium alone says of the signatures, for the first open: checking them loads `engine/sign`. */
import type { PdfDocument } from './document';

/**
 * Number of signed signature fields. PDFium counts every /Sig field,
 * including unsigned ones, so check for contents.
 */
export function countSignatures(doc: PdfDocument): number {
  const m = doc.m;
  let n = 0;
  const count = m.FPDF_GetSignatureCount(doc.handle);
  for (let i = 0; i < count; i++) {
    const sig = m.FPDF_GetSignatureObject(doc.handle, i);
    if (sig && m.FPDFSignatureObj_GetContents(sig, 0, 0) > 0) n++;
  }
  return n;
}

/** A certification signature allows no changes (DocMDP P 1), so nothing may be signed. */
export function certifiedWithoutChanges(doc: PdfDocument): boolean {
  const m = doc.m;
  for (let i = 0; i < m.FPDF_GetSignatureCount(doc.handle); i++) {
    const sig = m.FPDF_GetSignatureObject(doc.handle, i);
    if (sig && m.FPDFSignatureObj_GetDocMDPPermission(sig) === 1) return true;
  }
  return false;
}
