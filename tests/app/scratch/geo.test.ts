import { readFileSync } from 'node:fs';
import { it } from 'vitest';
import '../../engine/helpers/pdfium';
import { useDocumentStore } from '@/app/stores/documentStore';
import { editorStore, enterEditMode } from '@/app/editor/editorSession';
import { readPage } from '@/engine/text/session';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { setFallbackFontSource } from '@/engine/text/config';
it('geo', async () => {
  setFallbackFontSource({ bytes: new Uint8Array(readFileSync('public/fonts/NotoSans-Regular.ttf')) });
  await useDocumentStore.getState().openBytes({ name: 'c.pdf', bytes: new Uint8Array(readFileSync('tests/fixtures/chromium-subset.pdf')) });
  await enterEditMode();
  readPage(editorStore, 0);
  const lede = () => editorStore.document!.page(0).runs.find((r) => r.text.startsWith('We propose'))!;
  const dump = (label: string) => {
    const s = lede().paragraphLineSlots[0]!;
    const i = s.mergedFromTexts.findIndex((t, k) => t === 'i' && s.mergedFromTexts[k + 1] === 'd');
    console.log(label, s.mergedFromTexts.slice(i, i + 11).map((t, k) => `${JSON.stringify(t)}@${s.mergedFromCharStarts[i + k]}[${s.mergedFromBounds[i + k]!.x.toFixed(2)}-${s.mergedFromBounds[i + k]!.right.toFixed(2)}]`).join(' '));
  };
  dump('before');
  for (const typed of ['i', 'ie', 'ies']) {
    const r = lede();
    editorStore.dispatch(new EditTextCommand({ pageIndex: 0, runId: r.id, nextText: r.text.replace(/identity\w* /, `identity${typed} `) }));
    dump(`after ${typed}`);
  }
  const { currentDocumentBytes } = await import('@/app/editor/editorSession');
  const { PdfDocument } = await import('@/engine/pdfium/document');
  const { readUtf16, readUtf8 } = await import('@/engine/pdfium/memory');
  const bytes = (await currentDocumentBytes())!;
  const { execFileSync } = await import('node:child_process');
  console.log('POPPLER', execFileSync('pdftotext', ['-f', '1', '-l', '1', '-', '-'], { input: bytes }).toString().split('\n').find((l) => l.includes('propose')));
  console.log('POPPLER-RAW', execFileSync('pdftotext', ['-raw', '-f', '1', '-l', '1', '-', '-'], { input: bytes }).toString().split('\n').find((l) => l.includes('propose')));
  const doc = await PdfDocument.open(bytes);
  const m = doc.m; const page = doc.page(0); const tp = m.FPDFText_LoadPage(page);
  for (let i = 0; i < m.FPDFPage_CountObjects(page); i++) {
    const o = m.FPDFPage_GetObject(page, i);
    if (m.FPDFPageObj_GetType(o) !== 1) continue;
    const text = readUtf16(m, (b, l) => m.FPDFTextObj_GetText(o, tp, b, l));
    const f = m.FPDFTextObj_GetFont(o);
    const name = readUtf8(m, (b, l) => m.FPDFFont_GetBaseFontName(f, b, l));
    const mat = new Float32Array(6); const ptr = m.pdfium.wasmExports.malloc(24);
    m.FPDFPageObj_GetMatrix(o, ptr);
    const e = m.pdfium.getValue(ptr + 16, 'float'), fsz = m.pdfium.getValue(ptr, 'float'), fy = m.pdfium.getValue(ptr + 20, 'float');
    m.pdfium.wasmExports.free(ptr);
    if (e > 235 && e < 270 && /Noto|Times|Helv/.test(name) && text.trim()) console.log('OBJ', JSON.stringify(text), name, 'originX', e.toFixed(2), 'a', fsz.toFixed(3), 'y', fy.toFixed(3), 'size', (() => { const q = m.pdfium.wasmExports.malloc(4); m.FPDFTextObj_GetFontSize(o, q); const v = m.pdfium.getValue(q, 'float'); m.pdfium.wasmExports.free(q); return v.toFixed(3); })());
  }

});
