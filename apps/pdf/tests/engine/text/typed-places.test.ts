// SPDX-License-Identifier: Apache-2.0
// A word of a line is replaced letter by letter: every letter ends up where the same line, written
// by the maker of the file, has it (docs/spec/editors/pdf.md, What an edit keeps of its page).
import { readFileSync } from 'node:fs';
import '../helpers/pdfium';
import { expect, it } from 'vitest';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { lettersOf } from '@/engine/text/commands/splitObject';
import { close, open, runs } from './cov-obj-helpers';
import { buildClassicPdf, streamBody } from './pdfFixtures';

const TURNED = {
  'turned left': '0 12 -12 0 40 100',
  'turned right': '0 -12 12 0 20 500',
  'turned by 30°': '10.392 6 -6 10.392 40 100',
};
const HEADING = '32 0 0 32 80 700';
/** Tc of a size of 1: InDesign and Acrobat space most text a little. */
const TIGHT = -0.04;

type Line = [matrix: string, text: string];
const FONT = '/Font << /F1 5 0 R >>';
const file = (content: string, form = '') =>
  buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
      {
        num: 3,
        body:
          '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R ' +
          `/Resources << ${FONT} /XObject << /X1 6 0 R >> >> >>`,
      },
      { num: 4, body: streamBody('', content) },
      { num: 5, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' },
      {
        num: 6,
        body: streamBody(
          `/Type /XObject /Subtype /Form /BBox [0 0 800 1200] /Resources << ${FONT} >>`,
          form,
        ),
      },
    ],
    1,
  );
/** With `form`, a form XObject that the page shows at three quarters holds the lines. */
const page = (lines: Line[], spacing: number, { justified = 0, form = false } = {}) => {
  const content =
    `BT /F1 1 Tf ${spacing} Tc ${justified} Tw ` +
    `${lines.map(([at, text]) => `${at} Tm (${text}) Tj`).join(' ')} ET`;
  return form ? file('q .75 0 0 .75 0 0 cm /X1 Do Q', content) : file(content);
};

/** The visible letters of the page after `word` of the line `text` was deleted and `next` typed. */
async function letters(bytes: Uint8Array, text: string, word = '', next = '') {
  const session = await open(bytes);
  const { id } = runs(session).find((run) => run.text === text)!;
  const at = word ? text.indexOf(word) : text.length;
  const states = [
    ...Array.from(word, (_, i) => word.slice(0, word.length - 1 - i)),
    ...Array.from(next, (_, i) => next.slice(0, i + 1)),
  ];
  for (const state of states) {
    const nextText = text.slice(0, at) + state + text.slice(at + word.length);
    session.store.dispatch(new EditTextCommand({ pageIndex: 0, runId: id, nextText }));
  }
  const found = lettersOf(session.doc.module, session.doc.page(0).pagePtr);
  close(session);
  return found.filter((letter) => letter.text.trim());
}

async function expectPlaces(
  lines: Line[],
  text: string,
  word: string,
  next: string,
  spacing = TIGHT,
  form = false,
) {
  const after = text.replace(word, next);
  const want = await letters(
    page(
      lines.map(([at, line]) => [at, line === text ? after : line]),
      spacing,
      { form },
    ),
    after,
  );
  const got = await letters(page(lines, spacing, { form }), text, word, next);
  expect(got).toHaveLength(want.length);
  const off = want.map((letter) =>
    Math.min(
      ...got
        .filter((each) => each.text === letter.text)
        .map(({ x, y }) => Math.hypot(x - letter.x, y - letter.y)),
    ),
  );
  expect(off.filter((distance) => distance > 0.5)).toEqual([]);
}

it.each(Object.entries(TURNED))('in a heading beside text %s', (_, turned) =>
  expectPlaces(
    [
      [turned, 'rhombus sport'],
      [HEADING, 'for the sport'],
    ],
    'for the sport',
    'sport',
    'short',
  ),
);

it.each(Object.entries(TURNED))('in a line %s', (_, turned) =>
  expectPlaces([[turned, 'for the sport']], 'for the sport', 'sport', 'short', 0),
);

it.each([TIGHT, 0, 0.1])('in the middle and at the start of a line spaced by %s', async (by) => {
  const line: Line[] = [[HEADING, 'Rules for the sport']];
  await expectPlaces(line, 'Rules for the sport', 'for', 'from', by);
  await expectPlaces(line, 'Rules for the sport', 'Rules', 'Hints', by);
});

it('in text that a scaled form holds', () =>
  expectPlaces(
    [
      ['32 0 0 32 80 900', 'rhombus sport'],
      [HEADING, 'for the sport'],
    ],
    'for the sport',
    'sport',
    'short',
    0,
    true,
  ));

it('in a heading beside a spaced watermark turned by 45°', async () => {
  const mark = '/F1 1 Tf .08 Tc 8.485 8.485 -8.485 8.485 100 200 Tm (DRAFT COPY) Tj';
  const sheet = (text: string) => file(`BT ${mark} 0 Tc ${HEADING} Tm (${text}) Tj ET`);
  const heading = (found: { x: number; y: number }[]) =>
    found.filter(({ y }) => y > 600).map(({ x }) => x);
  const want = heading(await letters(sheet('DRAFT COPIES'), 'DRAFT COPIES'));
  const session = await open(sheet('DRAFT COPY'));
  const { id } = runs(session).find(({ bounds }) => bounds.y > 600)!;
  session.store.dispatch(
    new EditTextCommand({ pageIndex: 0, runId: id, nextText: 'DRAFT COPIES' }),
  );
  const found = lettersOf(session.doc.module, session.doc.page(0).pagePtr);
  close(session);
  const got = heading(found.filter((letter) => letter.text.trim()));
  expect(got.map((x, i) => Math.abs(x - want[i]!)).filter((off) => off > 0.5)).toEqual([]);
  expect(got).toHaveLength(want.length);
});

it('after a syllable that is one glyph', async () => {
  const session = await open(new Uint8Array(readFileSync('tests/fixtures/libreoffice-hindi.pdf')));
  const [run] = runs(session);
  const nextText = run!.text.replace('बुद्धि', 'बुद्धि!');
  session.store.dispatch(new EditTextCommand({ pageIndex: 0, runId: run!.id, nextText }));
  const found = lettersOf(session.doc.module, session.doc.page(0).pagePtr);
  close(session);
  // the ink of the syllable ends there
  expect(found.find(({ text }) => text === '!')!.x).toBeCloseTo(555.7, 0);
});

it('at the end of a justified line', async () => {
  const text = 'Rules for the sport';
  const [line, longer] = [text, `${text} an`].map((each) =>
    page([[HEADING, each]], 0, { justified: 0.06 }),
  );
  const end = (found: { x: number }[]) => found.at(-2)!.x;
  const want = end(await letters(longer!, `${text} an`));
  // the typed space is an ordinary one, without the 0.06 em of the line's own
  expect(end(await letters(line!, text, '', ' an'))).toBeCloseTo(want - 0.06 * 32, 0);
});
