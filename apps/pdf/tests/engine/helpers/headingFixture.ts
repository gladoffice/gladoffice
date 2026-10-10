// SPDX-License-Identifier: Apache-2.0
import { getPdfium } from '@/engine/pdfium/module';
import { withAlloc, withUtf16 } from '@/engine/pdfium/memory';

export async function headingFixture(): Promise<Uint8Array> {
  const m = await getPdfium();
  const document = m.FPDF_CreateNewDocument();
  const font = m.FPDFText_LoadStandardFont(document, 'Helvetica');
  for (let pageIndex = 0; pageIndex < 3; pageIndex++) {
    const page = m.FPDFPage_New(document, pageIndex, 600, 800);
    const add = (text: string, size: number, y: number) => {
      const object = m.FPDFPageObj_CreateTextObj(document, font, size);
      withUtf16(m, text, (ptr) => m.FPDFText_SetText(object, ptr));
      m.FPDFPageObj_Transform(object, 1, 0, 0, 1, 50, y);
      m.FPDFPage_InsertObject(page, object);
    };
    add('Repeated publication', 26, 770);
    add(`Chapter ${pageIndex + 1}`, 24, 700);
    for (let i = 0; i < 8; i++)
      add('Body text with enough characters for a reliable body font.', 12, 620 - i * 25);
    add(`Section ${pageIndex + 1}`, 18, 380);
    m.FPDFPage_GenerateContent(page);
    m.FPDF_ClosePage(page);
  }
  const writer = m.PDFiumExt_OpenFileWriter();
  try {
    if (!m.FPDF_SaveAsCopy(document, writer, 2)) throw new Error('Cannot save heading fixture');
    const size = m.PDFiumExt_GetFileWriterSize(writer);
    return withAlloc(m, size, (pointer) => {
      m.PDFiumExt_GetFileWriterData(writer, pointer, size);
      const memory = (m.pdfium.wasmExports as unknown as { memory: WebAssembly.Memory }).memory;
      return new Uint8Array(memory.buffer, pointer, size).slice();
    });
  } finally {
    m.PDFiumExt_CloseFileWriter(writer);
    m.FPDF_CloseDocument(document);
  }
}
