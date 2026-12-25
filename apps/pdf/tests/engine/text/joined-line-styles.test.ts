// SPDX-License-Identifier: Apache-2.0
// Lines joined or broken by an edit keep their bold and coloured words, and Undo puts back the
// very objects the page had (docs/spec/pdf-reading-ui.md).
import '../helpers/pdfium';
import { expect, it } from 'vitest';
import { getPdfium } from '@/engine/pdfium/module';
import { readF32, readI32, withAlloc, withUtf16 } from '@/engine/pdfium/memory';
import { fontStyleClass } from '@/engine/text/charcode/fontLookup';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { ReflowWrapCommand } from '@/engine/text/commands/ReflowWrapCommand';
import type { EditSession } from '@/engine/text/session';
import { saveDocumentBytes } from '../helpers/fixtures';
import { close, open, reopen, runs } from './cov-obj-helpers';

// one text object for each part; * is bold and red
const LINES = [
  'The board shall *always* meet in the hall and',
  'keep *minutes* of what it has decided there',
  'and send them to *every member* by post',
];

async function page() {
  const m = await getPdfium();
  const doc = m.FPDF_CreateNewDocument();
  const sheet = m.FPDFPage_New(doc, 0, 595, 842);
  const fonts = ['Helvetica', 'Helvetica-Bold'].map((f) => m.FPDFText_LoadStandardFont(doc, f));
  LINES.forEach((line, i) => {
    let x = 72;
    line.split('*').forEach((text, part) => {
      const object = m.FPDFPageObj_CreateTextObj(doc, fonts[part % 2]!, 12);
      withUtf16(m, text, (ptr) => m.FPDFText_SetText(object, ptr));
      if (part % 2) m.FPDFPageObj_SetFillColor(object, 200, 0, 0, 255);
      const right = edges(m, object).right;
      m.FPDFPageObj_Transform(object, 1, 0, 0, 1, x, 700 - i * 15);
      m.FPDFPage_InsertObject(sheet, object);
      x += right + (/ $/.test(text) ? 3.3 : 0);
    });
  });
  m.FPDFPage_GenerateContent(sheet);
  m.FPDF_ClosePage(sheet);
  const bytes = saveDocumentBytes(m, doc);
  m.FPDF_CloseDocument(doc);
  return bytes;
}

type Module = Awaited<ReturnType<typeof getPdfium>>;
const edges = (m: Module, object: number) =>
  withAlloc(m, 16, (p) => {
    m.FPDFPageObj_GetBounds(object, p, p + 4, p + 8, p + 12);
    return { left: readF32(m, p), right: readF32(m, p + 8) };
  });
const isRed = (m: Module, object: number) =>
  withAlloc(m, 16, (p) => {
    m.FPDFPageObj_GetFillColor(object, p, p + 4, p + 8, p + 12);
    return readI32(m, p) === 200;
  });

/** The lines as LINES writes them, what is bold and red marked; the objects must not overlap. */
function styled(s: EditSession): string[] {
  const m = s.doc.module as unknown as Module;
  const [run] = runs(s);
  return run!.paragraphLineSlots.map((slot, i) => {
    const letters = [...run!.text.split('\n')[i]!];
    const marked = letters.map(() => false);
    let end = 0;
    slot.mergedFromPtrs.forEach((ptr, k) => {
      const { left, right } = edges(m, ptr);
      expect(left).toBeGreaterThan(end - 0.5);
      if (end) expect(left - end).toBeLessThan(8);
      end = right;
      const bold = !!fontStyleClass(s.doc.module, m.FPDFTextObj_GetFont(ptr))?.bold;
      expect(isRed(m, ptr)).toBe(bold);
      const [text, start] = [slot.mergedFromTexts[k]!, slot.mergedFromCharStarts[k]!];
      for (let at = 0; at < text.length; at++) marked[start + at] = bold && text[at] !== ' ';
    });
    return letters
      .map((ch, at) => (marked[at] ? `*${ch}*` : ch))
      .join('')
      .replace(/\*\*/g, '')
      .replace(/\* \*/g, ' ');
  });
}

/** Every object of the page in order: which one, where it is. */
function objects(s: EditSession) {
  const m = s.doc.module;
  const sheet = s.doc.page(0).pagePtr;
  return Array.from({ length: m.FPDFPage_CountObjects(sheet) }, (_, i) => {
    const ptr = m.FPDFPage_GetObject(sheet, i);
    return withAlloc(m, 24, (p) => {
      m.FPDFPageObj_GetMatrix(ptr, p);
      return [ptr, ...[16, 20].map((at) => Math.round(readF32(m, p + at) * 100) / 100)];
    });
  });
}

const [A, B, C] = LINES as [string, string, string];
const CASES: Record<string, { from: string; to: string; lines: string[] }> = {
  'a joined line': { from: 'and\nkeep', to: 'and keep', lines: [`${A} ${B}`, C] },
  'a line joined without a space': { from: 'and\nkeep', to: 'andkeep', lines: [`${A}${B}`, C] },
  'words replaced across a line end': {
    from: 'hall and\nkeep',
    to: 'room or hold',
    lines: [`${A.replace('hall and', 'room or hold')}${B.slice(4)}`, C],
  },
  'three lines joined': {
    from: `and\n${B.replaceAll('*', '')}\nand send`,
    to: 'and send',
    lines: [`${A}${C.slice(3)}`],
  },
  'a line broken between two words': {
    from: 'in the',
    to: 'in\nthe',
    lines: [A.slice(0, 32), A.slice(33), B, C],
  },
  'a line broken inside a bold word': {
    from: 'minutes',
    to: 'min\nutes',
    lines: [A, 'keep *min*', '*utes* of what it has decided there', C],
  },
  'a line broken between two bold words': {
    from: 'every member',
    to: 'every\nmember',
    lines: [A, B, 'and send them to *every*', '*member* by post'],
  },
  'a line broken before a bold word': {
    from: 'keep minutes',
    to: 'keep\nminutes',
    lines: [A, 'keep', '*minutes* of what it has decided there', C],
  },
};

for (const [name, { from, to, lines }] of Object.entries(CASES)) {
  it(`${name} keeps the bold and coloured words, and Undo brings back the same objects`, async () => {
    const s = await open(await page());
    const [run] = runs(s);
    expect(styled(s)).toEqual(LINES);
    const before = objects(s);
    expect(run!.text).toContain(from);
    const nextText = run!.text.replace(from, to);
    s.store.dispatch(new EditTextCommand({ pageIndex: 0, runId: run!.id, nextText }));
    expect(runs(s)[0]!.text).toBe(nextText);
    expect(styled(s)).toEqual(lines);

    s.store.undo();
    expect(objects(s)).toEqual(before);
    expect(styled(s)).toEqual(LINES);
    s.store.redo();
    expect(styled(s)).toEqual(lines);

    const again = await reopen(s);
    const text = runs(again).map((r) => r.text.replace(/\s+/g, ' '));
    expect(text.join(' ')).toBe(nextText.replace(/\s+/g, ' '));
    close(again);
    close(s);
  });
}

it('a joined line that Wrap breaks again keeps the bold and coloured words', async () => {
  const s = await open(await page());
  const [run] = runs(s);
  const maxWidthPt = run!.bounds.width;
  const before = objects(s);
  const nextText = run!.text.replace('and\nkeep', 'and there keep');
  s.store.dispatch(new EditTextCommand({ pageIndex: 0, runId: run!.id, nextText }));
  s.store.dispatch(new ReflowWrapCommand({ pageIndex: 0, runId: run!.id, maxWidthPt }));
  expect(styled(s).join(' ')).toBe(LINES.join(' ').replace('and keep', 'and there keep'));
  while (s.store.history.canUndo) s.store.undo();
  expect(objects(s)).toEqual(before);
  close(s);
});
