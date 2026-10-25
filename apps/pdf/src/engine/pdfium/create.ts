// SPDX-License-Identifier: Apache-2.0
import { getPdfium } from './module';
import { withAlloc } from './memory';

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
  const writer = m.PDFiumExt_OpenFileWriter();
  try {
    m.FPDF_SaveAsCopy(doc, writer, 2);
    const length = m.PDFiumExt_GetFileWriterSize(writer);
    return withAlloc(m, length, (out) => {
      m.PDFiumExt_GetFileWriterData(writer, out, length);
      return new Uint8Array(
        (m.pdfium.wasmExports as unknown as { memory: WebAssembly.Memory }).memory.buffer,
        out,
        length,
      ).slice();
    });
  } finally {
    m.PDFiumExt_CloseFileWriter(writer);
    m.FPDF_CloseDocument(doc);
  }
}
