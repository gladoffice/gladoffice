// SPDX-License-Identifier: Apache-2.0
// Which line ends the document made for its width only (docs/spec/pdf-reading-ui.md).
import { expect, it } from 'vitest';
import { close, linesPage, open, runs, type Line } from './cov-obj-helpers';

/** For each line of the paragraph, whether it begins at a soft line end. */
async function soft(lines: (string | Line)[]) {
  const s = await open(
    await linesPage(lines.map((line) => (typeof line === 'string' ? { text: line, x: 72 } : line))),
  );
  expect(runs(s)).toHaveLength(1);
  const marks = runs(s)[0]!.paragraphLineSlots.map(({ softStart }) => !!softStart);
  close(s);
  return marks;
}

it('a line whose next word had no room ends softly', async () => {
  expect(
    await soft([
      'The board met on the third Thursday of the month',
      'in the old town hall, and all of the members',
      'agreed to it.',
      'The chair thanked everybody for coming to the',
      'and closed the meeting.',
    ]),
  ).toEqual([false, true, true, false, true]);
});

const HARD: Record<string, (string | Line)[]> = {
  'narrow cells': ['Number of', 'members at', 'the meeting'],
  'two cells read as one line': [0, 1, 2].map(
    () => `The first cell of a row${' '.repeat(12)}and the second one of it`,
  ),
  'list items': [
    '1. The board shall meet each month in the hall',
    '2. Each member has one vote and may give it all',
    '– to another member in writing before the date',
  ],
  'contents lines': [
    'The rules of the society and its board ........ 12',
    'The members and what they are to pay .......... 14',
    'The library and its garden .................... 17',
  ],
  'hyphenated ends': [
    'The board met on the third Thursday of the mon-',
    'th in the old town hall, where all of the mem-',
    'bers agreed',
  ],
};
for (const [name, lines] of Object.entries(HARD))
  it(`cells, list items, contents lines and hyphenated ends are hard: ${name}`, async () => {
    expect(await soft(lines)).not.toContain(true);
  });
