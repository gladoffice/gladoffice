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
import { lettersOf } from '@/engine/text/commands/splitObject';
import { close, open, reopen, runs } from './cov-obj-helpers';
import { buildClassicPdf, streamBody } from './pdfFixtures';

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
  const nextText = run!.text.replace('and\nkeep', 'and keep');
  s.store.dispatch(new EditTextCommand({ pageIndex: 0, runId: run!.id, nextText }));
  s.store.dispatch(new ReflowWrapCommand({ pageIndex: 0, runId: run!.id, maxWidthPt }));
  expect(styled(s).join(' ')).toBe(LINES.join(' '));
  close(s);
});

/** Three red lines, an object each, with kerning; "q" and "~" read as "w" and "fi" from here on. */
const kerned = (under = '') =>
  buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 595 842] >>' },
      {
        num: 3,
        body: '<< /Type /Page /Parent 2 0 R /Contents 6 0 R /Resources << /Font << /F 4 0 R >> /Shading << /S << /ShadingType 2 /ColorSpace /DeviceRGB /Coords [0 0 595 0] /Function << /FunctionType 2 /Domain [0 1] /C0 [1 .9 .6] /C1 [.6 .8 1] /N 1 >> >> >> >> >>',
      },
      {
        num: 4,
        body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding /ToUnicode 5 0 R >>',
      },
      {
        num: 5,
        body: streamBody(
          '',
          '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /U def /CMapType 2 def 1 begincodespacerange <00> <FF> endcodespacerange 1 beginbfrange <20> <70> <0020> endbfrange 1 beginbfchar <71> <0077> endbfchar 1 beginbfrange <72> <7D> <0072> endbfrange 1 beginbfchar <7E> <00660069> endbfchar endcmap end end',
        ),
      },
      {
        num: 6,
        body: streamBody(
          '',
          under +
            '0.8 0 0 rg BT /F 12 Tf 15 TL 72 700 Td [(The w) 90 (ords of a q) -120 (ide) -250 ( line and more)] TJ T* [(an) 60 (other line be) -80 (low the first)] TJ T* (and the ~nal one of them) Tj ET',
        ),
      },
    ],
    1,
  );
const KERNED = kerned();
const enter = (s: EditSession, from: string, to: string) => {
  const run = runs(s)[0]!;
  expect(run.text).toContain(from);
  const command = new EditTextCommand({
    pageIndex: 0,
    runId: run.id,
    nextText: run.text.replace(from, to),
  });
  s.store.dispatch(command);
  return command;
};
/** What is drawn from the letters `first` on: each letter with its distance from the first one. */
const drawn = (s: EditSession, first: string, count: number) => {
  const letters = lettersOf(s.doc.module, s.doc.page(0).pagePtr).filter(({ text }) => text > ' ');
  const at = letters
    .map(({ text }) => text)
    .join('')
    .indexOf(first);
  expect(at).toBeGreaterThanOrEqual(0);
  const part = letters.slice(at, at + count);
  return part.map(({ text, x }) => [text, Math.round((x - part[0]!.x) * 20) / 20]);
};

it('an object cut in two keeps its codes, kerning, font and colour', async () => {
  const s = await open(KERNED);
  const m = s.doc.module as unknown as Module;
  const [before] = objects(s);
  const font = m.FPDFTextObj_GetFont(before![0]!);
  const [head, tail] = [drawn(s, 'Thewords', 10), drawn(s, 'awideline', 16)];
  enter(s, 'of a', 'of\na');
  expect(
    runs(s)[0]!
      .text.split('\n')
      .map((line) => line.trim()),
  ).toEqual([
    'The words of',
    'a wide line and more',
    'another line below the first',
    'and the final one of them',
  ]);
  const halves = objects(s).slice(0, 2);
  expect(halves.map(([, x, y]) => [x, y])).toEqual([
    [72, 700],
    [72, 685],
  ]);
  for (const [ptr] of halves) {
    expect(m.FPDFTextObj_GetFont(ptr!)).toBe(font);
    expect(
      withAlloc(
        m,
        16,
        (p) => (m.FPDFPageObj_GetFillColor(ptr!, p, p + 4, p + 8, p + 12), readI32(m, p)),
      ),
    ).toBe(204);
  }
  const again = await reopen(s);
  for (const session of [s, again]) {
    expect(drawn(session, 'Thewords', 10)).toEqual(head);
    expect(drawn(session, 'awideline', 16)).toEqual(tail);
  }
  close(again);
  close(s);
});

it("an object cut twice, moved and undone is the page's own object again", async () => {
  const s = await open(KERNED);
  const before = objects(s);
  enter(s, 'of a', 'of\na');
  enter(s, 'line and', 'line\nand');
  expect(objects(s)).toHaveLength(before.length + 2);
  while (s.store.history.canUndo) s.store.undo();
  expect(objects(s)).toEqual(before);
  s.store.redo();
  s.store.redo();
  expect(runs(s)[0]!.text).toContain('of\na wide line\nand more');
  close(s);
});

it('Enter cuts an object also when PDFium leaves a gradient of the page out of the content it writes', async () => {
  const s = await open(kerned('q 0 600 595 200 re W n /S sh Q '));
  // the first edit makes PDFium write the page
  enter(s, 'of a', 'of\na');
  const [head, tail] = [drawn(s, 'anotherline', 11), drawn(s, 'belowthefirst', 13)];
  expect(enter(s, 'line below', 'line\nbelow').refused()).toBe(false);
  expect(runs(s)[0]!.text).toContain('another line\nbelow the first');
  expect(drawn(s, 'anotherline', 11)).toEqual(head);
  expect(drawn(s, 'belowthefirst', 13)).toEqual(tail);
  close(s);
});

it('an object that cannot be cut exactly stays whole, and Enter in it is refused with nothing to undo', async () => {
  const s = await open(KERNED);
  const before = objects(s);
  const { text } = runs(s)[0]!;
  // one glyph draws both letters
  expect(enter(s, 'final', 'f\ninal').refused()).toBe(true);
  expect(runs(s)[0]!.text).toBe(text);
  expect(objects(s)).toEqual(before);
  expect(s.store.history.canUndo).toBe(false);
  close(s);
});
