// SPDX-License-Identifier: Apache-2.0
// Two lines joined by an edit are broken again; every line keeps its own left edge
// (docs/spec/pdf-reading-ui.md).
import '../helpers/pdfium';
import { expect, it } from 'vitest';
import { getPdfium } from '@/engine/pdfium/module';
import { readF32, withAlloc, withUtf16 } from '@/engine/pdfium/memory';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { ReflowWrapCommand } from '@/engine/text/commands/ReflowWrapCommand';
import type { EditSession } from '@/engine/text/session';
import { saveDocumentBytes } from '../helpers/fixtures';
import { close, open, runs } from './cov-obj-helpers';

type Line = { text: string; x?: number; centre?: number; size?: number; row?: number };

/** Lines of 12 pt Helvetica, 15 pt apart, at a left edge or around a centre. */
async function page(lines: Line[]) {
  const m = await getPdfium();
  const doc = m.FPDF_CreateNewDocument();
  const sheet = m.FPDFPage_New(doc, 0, 595, 842);
  const font = m.FPDFText_LoadStandardFont(doc, 'Helvetica');
  lines.forEach(({ text, x, centre, size = 12, row }, i) => {
    const object = m.FPDFPageObj_CreateTextObj(doc, font, size);
    withUtf16(m, text, (ptr) => m.FPDFText_SetText(object, ptr));
    const width = withAlloc(m, 16, (p) => {
      m.FPDFPageObj_GetBounds(object, p, p + 4, p + 8, p + 12);
      return readF32(m, p + 8);
    });
    m.FPDFPageObj_Transform(object, 1, 0, 0, 1, x ?? centre! - width / 2, 700 - (row ?? i) * 15);
    m.FPDFPage_InsertObject(sheet, object);
  });
  m.FPDFPage_GenerateContent(sheet);
  m.FPDF_ClosePage(sheet);
  const bytes = saveDocumentBytes(m, doc);
  m.FPDF_CloseDocument(doc);
  return bytes;
}

/** The left edge of every line on the page, top first, in tenths of a point. */
function edges(s: EditSession): number[] {
  const m = s.doc.module;
  const sheet = s.doc.page(0).pagePtr;
  const lines = new Map<number, number>();
  for (let i = 0; i < m.FPDFPage_CountObjects(sheet); i++) {
    const object = m.FPDFPage_GetObject(sheet, i);
    withAlloc(m, 24, (p) => {
      m.FPDFPageObj_GetMatrix(object, p);
      const [x, y] = [readF32(m, p + 16), Math.round(readF32(m, p + 20))];
      lines.set(y, Math.min(lines.get(y) ?? Infinity, x));
    });
  }
  return [...lines].sort((a, b) => b[0] - a[0]).map(([, x]) => Math.round(x * 10) / 10);
}

const CASES: Record<string, { lines: Line[]; from: string; to: string }> = {
  'centred lines': {
    lines: [
      { text: 'The spring meeting of the friends of', centre: 300 },
      { text: 'the old town library and its garden', centre: 300 },
      { text: 'will be held on Friday the second', centre: 300 },
      { text: 'of May at seven in the main hall', centre: 300 },
    ],
    from: 'of\nthe old',
    to: 'of the very old and beautiful',
  },
  'a first line indented': {
    lines: [
      { text: 'to the village, and the inn was closed already', x: 72 },
      { text: 'so they walked on along the river to the mill', x: 72 },
      { text: 'It was late in the evening when they came', x: 82 },
      { text: 'to the bridge, and the mill was dark as well', x: 72 },
    ],
    from: 'already\nso',
    to: 'already for the night so',
  },
  'a hanging list': {
    lines: [
      { text: '• The board shall meet each month and shall', x: 72 },
      { text: 'keep minutes of what it has decided there', x: 81 },
      { text: '• Each member has one vote and may give it', x: 72 },
      { text: 'to another member in writing', x: 81 },
    ],
    from: 'shall\nkeep',
    to: 'shall always keep good',
  },
  'the last line of a hanging list': {
    lines: [
      { text: '• The board shall meet each month and shall', x: 72 },
      { text: 'keep minutes of what it has decided there', x: 81 },
      { text: '• Each member has one vote and may give it', x: 72 },
      { text: 'to another member in writing', x: 81 },
    ],
    from: 'it\nto',
    to: 'it to',
  },
};

/** Every object of the page in order, and where it is. */
function objects(s: EditSession) {
  const m = s.doc.module;
  const sheet = s.doc.page(0).pagePtr;
  return Array.from({ length: m.FPDFPage_CountObjects(sheet) }, (_, i) => {
    const object = m.FPDFPage_GetObject(sheet, i);
    return withAlloc(m, 24, (p) => {
      m.FPDFPageObj_GetMatrix(object, p);
      return [object, ...[16, 20].map((at) => Math.round(readF32(m, p + at) * 100))];
    });
  });
}

const RUNNING = [
  'The spring meeting of the friends of the town library',
  'will be held on Friday the second of May at seven in',
  'the main hall, and all of the members are asked to be',
  'there in time.',
  'Tea will be served.',
];

for (const [name, from, to, wanted] of [
  [
    'longer words over a line end',
    'library\nwill',
    'library and garden will',
    [
      'The spring meeting of the friends of the town library',
      'and garden will be held on Friday the second of May',
      'at seven in the main hall, and all of the members are',
      'asked to be there in time.',
      'Tea will be served.',
    ],
  ],
  ['a line end taken out', 'library\nwill', 'library will', RUNNING],
] as const) {
  it(`${name}: the rest of a joined line runs on through the lines broken for their width, no further`, async () => {
    const s = await open(await page(RUNNING.map((text) => ({ text, x: 72 }))));
    const [run] = runs(s);
    const { width } = run!.bounds;
    const before = objects(s);
    const nextText = run!.text.replace(from, to);
    s.store.dispatch(new EditTextCommand({ pageIndex: 0, runId: run!.id, nextText }));
    s.store.dispatch(
      new ReflowWrapCommand({ pageIndex: 0, runId: run!.id, maxWidthPt: width + 2 }),
    );
    expect(runs(s)[0]!.text.split('\n')).toEqual(wanted);
    expect(edges(s)).toEqual(wanted.map(() => 72));
    while (s.store.history.canUndo) s.store.undo();
    expect(objects(s)).toEqual(before);
    expect(runs(s)[0]!.text).toBe(RUNNING.join('\n'));
    close(s);
  });
}

it('words put in at a joined line end stand after what is there, also when a list number is larger', async () => {
  const items = ['1.', '2.'].flatMap((number, i) => [
    { text: number, x: 72, size: 18, row: i },
    { text: 'an item in a smaller size than its number', x: 95, row: i },
  ]);
  const s = await open(await page(items));
  const [run] = runs(s);
  expect(run!.fontSize).toBe(18);
  const nextText = run!.text.replace('\n', ' and more ');
  expect(nextText).toContain('number and more 2.');
  s.store.dispatch(new EditTextCommand({ pageIndex: 0, runId: run!.id, nextText }));
  let end = 0;
  for (const { x, right } of runs(s)[0]!.paragraphLineSlots[0]!.mergedFromBounds) {
    expect(x).toBeGreaterThan(end);
    end = right;
  }
  close(s);
});

for (const [name, { lines, from, to }] of Object.entries(CASES)) {
  it(`${name}: a joined line too wide is broken, its rest at the edge its words had, the others stay`, async () => {
    const s = await open(await page(lines));
    const run = runs(s).find((r) => r.text.includes(from))!;
    const { text } = run;
    const { width } = run.bounds;
    const before = edges(s);
    const joined = lines.findIndex((line) => line.text.endsWith(from.split('\n')[0]!));
    const edit = (nextText: string) => {
      s.store.dispatch(new EditTextCommand({ pageIndex: 0, runId: run.id, nextText }));
      s.store.dispatch(new ReflowWrapCommand({ pageIndex: 0, runId: run.id, maxWidthPt: width }));
      const now = runs(s)[0]!;
      expect(now.bounds.width).toBeLessThanOrEqual(width + 1);
      expect(now.text.replace(/\s+/g, ' ')).toBe(nextText.replace(/\s+/g, ' '));
      const rest = edges(s).length - before.length + 1;
      expect(rest).toBeGreaterThan(0);
      const wanted = [...before];
      wanted.splice(joined + 1, 1, ...Array<number>(rest).fill(before[joined + 1]!));
      expect(edges(s)).toEqual(wanted);
      const slots = now.paragraphLineSlots.map((slot) => Math.round(slot.matrixE * 10) / 10);
      expect(slots).toEqual(wanted);
      return now.text;
    };
    const broken = edit(text.replace(from, to)).split('\n');
    broken[joined] += ' and then again';
    edit(broken.join('\n'));
    while (s.store.history.canUndo) s.store.undo();
    expect(edges(s)).toEqual(before);
    expect(runs(s)[0]!.text).toBe(text);
    close(s);
  });
}
