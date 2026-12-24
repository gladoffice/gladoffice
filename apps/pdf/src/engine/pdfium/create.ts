// SPDX-License-Identifier: Apache-2.0
import { getPdfium } from './module';
import { FULL, writeDocument } from './write';

/** A4 portrait in PDF points. */
export const A4 = { width: 595.276, height: 841.89 };
export const LETTER = { width: 612, height: 792 };

/** Serialise a fresh document consisting of `pages` blank pages. */
export async function createBlankDocument(
  pages = 1,
  size: { width: number; height: number } = A4,
): Promise<Uint8Array> {
  const m = await getPdfium();
  const doc = m.FPDF_CreateNewDocument();
  for (let i = 0; i < pages; i++) {
    const page = m.FPDFPage_New(doc, i, size.width, size.height);
    m.FPDFPage_GenerateContent(page);
    m.FPDF_ClosePage(page);
  }
  try {
    return writeDocument(m, doc, FULL).slice();
  } finally {
    m.FPDF_CloseDocument(doc);
  }
}
