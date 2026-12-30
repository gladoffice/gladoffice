// SPDX-License-Identifier: Apache-2.0
// Two lines joined by an edit are broken again; every line keeps its own left edge
// (docs/spec/pdf-reading-ui.md).
import '../helpers/pdfium';
import { expect, it } from 'vitest';
import { readF32, withAlloc } from '@/engine/pdfium/memory';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { ReflowWrapCommand } from '@/engine/text/commands/ReflowWrapCommand';
import type { EditSession } from '@/engine/text/session';
import { close, linesPage, open, reopen, runs, type Line } from './cov-obj-helpers';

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

/** `grows`: the line that a new one follows when words are added, if not the joined one. */
const CASES: Record<string, { lines: Line[]; from: string; to: string; grows?: number }> = {
  'centred lines': {
    lines: [
      { text: 'The spring meeting of the friends of', centre: 300 },
      { text: 'the old town library and its garden', centre: 300 },
      { text: 'will be held on Friday the second', centre: 300 },
      { text: 'of May at seven in the main hall', centre: 300 },
    ],
    from: 'of\nthe old',
    to: 'of the very old and beautiful',
    // every line end here was made for the width, so the rest runs down to the last line
    grows: 3,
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

it('words put in at a joined line end stand after what is there, also when a list number is larger', async () => {
  const items = ['1.', '2.'].flatMap((number, i) => [
    { text: number, x: 72, size: 18, row: i },
    { text: 'an item in a smaller size than its number', x: 95, row: i },
  ]);
  const s = await open(await linesPage(items));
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

for (const [name, { lines, from, to, grows }] of Object.entries(CASES)) {
  it(`${name}: a joined line too wide is broken, its rest at the edge its words had, the others stay`, async () => {
    const s = await open(await linesPage(lines));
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
      const at = grows ?? joined + 1;
      wanted.splice(at, 1, ...Array<number>(rest).fill(before[at]!));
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

const PARAGRAPH = [
  'The board met on the third Thursday of the month',
  'in the old town hall, and all of the members',
  'agreed to spend more on the library and on its',
  'garden at last.',
  'The chair thanked everybody for coming to the',
  'meeting and closed it.',
];
const plain = (lines: string[]) => linesPage(lines.map((text) => ({ text, x: 72 })));

/** Every object of the page in order: which one, and where it is. */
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

/** Edit the paragraph, then break it at the width it had; its lines. */
function editAndWrap(s: EditSession, from: string, to: string): string[] {
  const run = runs(s)[0]!;
  const maxWidthPt = run.bounds.width;
  expect(run.text).toContain(from);
  const nextText = run.text.replace(from, to);
  s.store.dispatch(new EditTextCommand({ pageIndex: 0, runId: run.id, nextText }));
  s.store.dispatch(new ReflowWrapCommand({ pageIndex: 0, runId: run.id, maxWidthPt }));
  expect(runs(s)[0]!.bounds.width).toBeLessThanOrEqual(maxWidthPt + 1);
  return runs(s)[0]!
    .text.split('\n')
    .map((line) => line.trimEnd());
}

it('words with no room run on, and the first line that takes them is the last one changed', async () => {
  const s = await open(await plain(PARAGRAPH));
  expect(editAndWrap(s, 'month\nin', 'month at noon in')).toEqual([
    'The board met on the third Thursday of the month',
    'at noon in the old town hall, and all of the',
    'members agreed to spend more on the library',
    'and on its garden at last.',
    ...PARAGRAPH.slice(4),
  ]);
  const again = await reopen(s);
  expect(
    runs(again)[0]!
      .text.split('\n')
      .map((line) => line.trimEnd()),
  ).toEqual(
    runs(s)[0]!
      .text.split('\n')
      .map((line) => line.trimEnd()),
  );
  close(again);
  close(s);
});

it('lines nobody edited keep their objects and places', async () => {
  const s = await open(await plain(PARAGRAPH));
  const before = objects(s);
  editAndWrap(s, 'month\nin', 'month at noon in');
  const after = objects(s).map((object) => object.join());
  for (const i of [0, 4, 5]) expect(after).toContain(before[i]!.join());
  close(s);
});

it('a line end taken out gives the old lines back', async () => {
  const s = await open(await plain(PARAGRAPH));
  const before = objects(s);
  expect(editAndWrap(s, 'members\nagreed', 'members agreed')).toEqual(PARAGRAPH);
  expect(objects(s)).toEqual(before);
  close(s);
});

it('before a hard line end the rest gets a line of its own', async () => {
  const s = await open(await plain(PARAGRAPH));
  const before = objects(s);
  expect(editAndWrap(s, 'last.', 'last, and to repair the northern bridge soon.')).toEqual([
    ...PARAGRAPH.slice(0, 3),
    'garden at last, and to repair the northern bridge',
    'soon.',
    ...PARAGRAPH.slice(4),
  ]);
  const after = objects(s).map((object) => object.join());
  for (const i of [0, 1, 2]) expect(after).toContain(before[i]!.join());
  for (const i of [4, 5]) {
    const [ptr, x, y] = before[i]!;
    expect(after).toContain([ptr, x, y! - 15].join());
  }
  close(s);
});

it('justified lines lose no letter and keep their gaps', async () => {
  // an object a word, unevenly spaced
  const words = PARAGRAPH.slice(0, 4).map((line) => line.split(' '));
  const advance = (word: string) => word.length * 5.6;
  const s = await open(
    await linesPage(
      words.flatMap((line, row) => {
        let x = 72;
        return line.map((text) => {
          const at = x;
          x += advance(text) + 4;
          return { text, x: at, row };
        });
      }),
    ),
  );
  const { text } = runs(s)[0]!;
  const gaps = () => {
    const places = new Map(objects(s).map(([ptr, x, y]) => [ptr, { x: x!, y: y! }]));
    return runs(s)[0]!.paragraphLineSlots.map((slot) =>
      slot.mergedFromPtrs.slice(1).map((ptr, k) => {
        const from = places.get(slot.mergedFromPtrs[k]!)!;
        return Math.round((places.get(ptr)!.x - from.x) * 10) / 10;
      }),
    );
  };
  const before = gaps();
  const lines = editAndWrap(s, 'month\nin', 'month in');
  expect(lines.join(' ')).toBe(text.replaceAll('\n', ' '));
  expect(gaps()).toEqual(before);
  const more = editAndWrap(s, 'old', 'old, very old');
  const letters = (of: string) => of.replace(/\s/g, '');
  expect(letters(more.join(''))).toBe(letters(text.replace('old', 'old, very old')));
  // the first line is as it was, and only one gap of a line that took words in is new
  expect(gaps()[0]).toEqual(before[0]);
  close(s);
});

it('Undo of a wrap brings back the same objects in the same order', async () => {
  const s = await open(await plain(PARAGRAPH));
  const before = objects(s);
  const { text } = runs(s)[0]!;
  const lines = editAndWrap(s, 'month\nin', 'month at noon in');
  while (s.store.history.canUndo) s.store.undo();
  expect(objects(s)).toEqual(before);
  expect(runs(s)[0]!.text).toBe(text);
  while (s.store.history.canRedo) s.store.redo();
  expect(
    runs(s)[0]!
      .text.split('\n')
      .map((line) => line.trimEnd()),
  ).toEqual(lines);
  close(s);
});
