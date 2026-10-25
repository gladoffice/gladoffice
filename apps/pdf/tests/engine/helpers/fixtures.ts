// SPDX-License-Identifier: Apache-2.0
/** Fixture PDFs generated with PDFium itself, so tests need no binary files. */
import './pdfium';
import { getPdfium, type Pdfium } from '@/engine/pdfium/module';
import { withAlloc, withUtf16 } from '@/engine/pdfium/memory';

export type FixtureKind = 'blank' | 'two-pages' | 'rect' | 'text';

export function saveDocumentBytes(m: Pdfium, doc: number, flags = 2): Uint8Array {
  const writer = m.PDFiumExt_OpenFileWriter();
  try {
    if (!m.FPDF_SaveAsCopy(doc, writer, flags)) throw new Error('save failed');
    const size = m.PDFiumExt_GetFileWriterSize(writer);
    return withAlloc(m, size, (out) => {
      m.PDFiumExt_GetFileWriterData(writer, out, size);
      return new Uint8Array(
        (m.pdfium.wasmExports as unknown as { memory: WebAssembly.Memory }).memory.buffer,
        out,
        size,
      ).slice();
    });
  } finally {
    m.PDFiumExt_CloseFileWriter(writer);
  }
}

export async function makeFixture(kind: FixtureKind): Promise<Uint8Array> {
  const m = await getPdfium();
  const doc = m.FPDF_CreateNewDocument();
  const page = m.FPDFPage_New(doc, 0, 595, 842);
  if (kind === 'two-pages') {
    const second = m.FPDFPage_New(doc, 1, 842, 595);
    m.FPDF_ClosePage(second);
  }
  if (kind === 'rect') {
    // Red 100x50 rectangle whose lower-left corner is at (100, 100).
    const rect = m.FPDFPageObj_CreateNewRect(100, 100, 100, 50);
    m.FPDFPageObj_SetFillColor(rect, 255, 0, 0, 255);
    m.FPDFPath_SetDrawMode(rect, 1, false);
    m.FPDFPage_InsertObject(page, rect);
    m.FPDFPage_GenerateContent(page);
  }
  if (kind === 'text') {
    const font = m.FPDFText_LoadStandardFont(doc, 'Helvetica');
    const text = m.FPDFPageObj_CreateTextObj(doc, font, 24);
    withUtf16(m, 'Hello GladOffice PDF', (ptr) => m.FPDFText_SetText(text, ptr));
    m.FPDFPageObj_Transform(text, 1, 0, 0, 1, 72, 700);
    m.FPDFPage_InsertObject(page, text);
    m.FPDFPage_GenerateContent(page);
  }
  m.FPDF_ClosePage(page);
  const bytes = saveDocumentBytes(m, doc);
  m.FPDF_CloseDocument(doc);
  return bytes;
}

export async function encryptFixture(
  bytes: Uint8Array,
  user: string,
  owner: string,
): Promise<Uint8Array> {
  const m = await getPdfium();
  const ptr = m.pdfium.wasmExports.malloc(bytes.length) as number;
  new Uint8Array(
    (m.pdfium.wasmExports as unknown as { memory: WebAssembly.Memory }).memory.buffer,
  ).set(bytes, ptr);
  const doc = m.FPDF_LoadMemDocument64(ptr, bytes.length, '');
  if (!doc) throw new Error('fixture: cannot reopen');
  if (!m.EPDF_SetEncryption(doc, user, owner, -1)) throw new Error('fixture: encrypt failed');
  const out = saveDocumentBytes(m, doc);
  m.FPDF_CloseDocument(doc);
  (m.pdfium.wasmExports.free as (p: number) => void)(ptr);
  return out;
}
