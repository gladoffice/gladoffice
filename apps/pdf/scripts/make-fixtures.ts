/** Generates binary fixtures used by the Playwright tests. Run: pnpm tsx scripts/make-fixtures.ts */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { init } from '@embedpdf/pdfium';

const require = createRequire(import.meta.url);
const wasmBinary = readFileSync(require.resolve('@embedpdf/pdfium/pdfium.wasm'));

async function main() {
  const m = await init({ wasmBinary });
  m.PDFiumExt_Init();
  const doc = m.FPDF_CreateNewDocument();
  const font = m.FPDFText_LoadStandardFont(doc, 'Helvetica');
  for (let i = 0; i < 2; i++) {
    const page = m.FPDFPage_New(doc, i, 595, 842);
    const rect = m.FPDFPageObj_CreateNewRect(72, 600, 200, 100);
    m.FPDFPageObj_SetFillColor(rect, i === 0 ? 220 : 30, 60, i === 0 ? 40 : 200, 255);
    m.FPDFPath_SetDrawMode(rect, 1, false);
    m.FPDFPage_InsertObject(page, rect);
    const text = m.FPDFPageObj_CreateTextObj(doc, font, 28);
    const s = `Sample page ${i + 1}`;
    const buf = new Uint8Array((s.length + 1) * 2);
    for (let k = 0; k < s.length; k++) buf[k * 2] = s.charCodeAt(k);
    const ptr = m.pdfium.wasmExports.malloc(buf.length) as number;
    new Uint8Array((m.pdfium.wasmExports as unknown as { memory: WebAssembly.Memory }).memory.buffer).set(buf, ptr);
    m.FPDFText_SetText(text, ptr);
    (m.pdfium.wasmExports.free as (p: number) => void)(ptr);
    m.FPDFPageObj_Transform(text, 1, 0, 0, 1, 72, 740);
    m.FPDFPage_InsertObject(page, text);
    m.FPDFPage_GenerateContent(page);
    m.FPDF_ClosePage(page);
  }
  const writer = m.PDFiumExt_OpenFileWriter();
  m.FPDF_SaveAsCopy(doc, writer, 2);
  const size = m.PDFiumExt_GetFileWriterSize(writer);
  const out = m.pdfium.wasmExports.malloc(size) as number;
  m.PDFiumExt_GetFileWriterData(writer, out, size);
  const bytes = new Uint8Array((m.pdfium.wasmExports as unknown as { memory: WebAssembly.Memory }).memory.buffer, out, size).slice();
  m.PDFiumExt_CloseFileWriter(writer);
  m.FPDF_CloseDocument(doc);
  const dir = join(process.cwd(), 'tests', 'e2e', 'fixtures');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'sample.pdf'), bytes);
  console.log('wrote', join(dir, 'sample.pdf'), bytes.length, 'bytes');
  copyFileSync(join(process.cwd(), 'tests', 'fixtures', 'subset-fonts.pdf'), join(dir, 'subset-fonts.pdf'));
}

void main();
