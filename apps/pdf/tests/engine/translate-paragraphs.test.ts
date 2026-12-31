// SPDX-License-Identifier: Apache-2.0
// Translate document in PDFs: letters put together into paragraphs (docs/spec/translate-document.md).
import { expect, it } from 'vitest';
import type { Drawing, Letter, Look } from '@/engine/translate/letters';
import { blocksOf, wordsKept } from '@/engine/translate/paragraphs';

const LOOK: Look = { face: 'sans', bold: false, italic: false, color: [0, 0, 0, 255] };

interface Piece {
  text: string;
  x: number;
  y: number;
  size?: number;
  look?: Partial<Look>;
  link?: number;
}

/** Every letter is half as wide as it is high (a Chinese one as wide), each piece an object. */
function draw(pieces: Piece[], more: Partial<Drawing> = {}): Drawing {
  const letters = pieces.flatMap(({ text, x, y, size = 10, look, link }, object) => {
    let pen = x;
    let space = false;
    return [...text].flatMap((letter): Letter[] => {
      const advance = /\p{Script=Han}|[，。]/u.test(letter) ? size : size / 2;
      const at = pen;
      pen += advance;
      const before = space;
      space = letter === ' ';
      if (space) return [];
      const own = { ...LOOK, ...look };
      return [
        { text: letter, x: at, y, advance, size, angle: 0, object, look: own, space: before, link },
      ];
    });
  });
  const page = { left: 0, bottom: 0, right: 600, top: 800 };
  const none = { rules: [], dashes: [], pictures: [], fields: [], silent: [], nested: new Map() };
  return { letters, ...none, page, ...more };
}

const texts = (drawing: Drawing) =>
  blocksOf(drawing).flatMap(({ text }) => (text === null ? [] : [text]));
const lines = (x: number, y: number, all: string[], step = 12) =>
  all.map((text, i) => ({ text, x, y: y - i * step }));

it('lines of a paragraph join, and a short last line ends it', () => {
  expect(
    texts(
      draw(
        lines(50, 700, [
          'The board met on Tuesday to talk about',
          'the budget of the next year and closed',
          'the meeting.',
          'Another paragraph follows without any',
          'space before it.',
        ]),
      ),
    ),
  ).toEqual([
    'The board met on Tuesday to talk about the budget of the next year and closed the meeting.',
    'Another paragraph follows without any space before it.',
  ]);
});

it('a paragraph with a sign without a name stays and is told, a number is not', () => {
  const drawing = draw([
    ...lines(50, 700, ['A formula with a sign']),
    { text: '1,250', x: 50, y: 600 },
  ]);
  drawing.letters[5]!.text = '';
  const blocks = blocksOf(drawing);
  expect(blocks.map(({ text }) => text)).toEqual([null, null]);
  expect(blocks.map(wordsKept).map((words) => /with a sign$/.test(words))).toEqual([true, false]);
  expect(wordsKept(blocks[1]!)).toBe('');
});

it('columns and table cells stay apart', () => {
  const left = ['Two columns of text stand beside', 'each other and are read apart'];
  const right = ['The second one has its own lines', 'on the same height as the first'];
  expect(texts(draw([...lines(50, 700, left), ...lines(240, 700, right)]))).toEqual([
    left.join(' '),
    right.join(' '),
  ]);
  const cells = [
    ['Name of the item', 'Price', 'Stock'],
    ['Apples', '12', 'Many'],
    ['Pears', '7', 'None'],
  ];
  expect(
    texts(
      draw(
        cells.flatMap((row, y) =>
          row.map((text, x) => ({ text, x: 50 + x * 120, y: 700 - y * 15 })),
        ),
      ),
    ),
  ).toEqual(['Name of the item', 'Price', 'Stock', 'Apples', 'Many', 'Pears', 'None']);
});

it('a drawn line, a bullet, a number and an indent start a paragraph', () => {
  const two = lines(50, 700, [
    'A cell of a table with long text',
    'Another cell with some more text',
  ]);
  expect(texts(draw(two))).toHaveLength(1);
  expect(texts(draw(two, { rules: [[40, 696, 400, 696]] }))).toHaveLength(2);
  expect(
    texts(
      draw([
        { text: '•', x: 50, y: 700 },
        { text: 'The first item is long and goes on', x: 65, y: 700 },
        { text: 'in a second line of the same width', x: 65, y: 688 },
        { text: '•', x: 50, y: 676 },
        { text: 'The second item', x: 65, y: 676 },
        { text: '1. A numbered item that is long too', x: 50, y: 652 },
        { text: 'hangs under its number for a while', x: 62, y: 640 },
        { text: '2. The next one', x: 50, y: 628 },
      ]),
    ),
  ).toEqual([
    'The first item is long and goes on in a second line of the same width',
    'The second item',
    '1. A numbered item that is long too hangs under its number for a while',
    '2. The next one',
  ]);
  expect(
    texts(
      draw([
        { text: 'The end of one paragraph fills the line', x: 50, y: 700 },
        { text: 'An indented line starts the next one', x: 70, y: 688 },
        { text: 'which goes on at the margin of the page', x: 50, y: 676 },
      ]),
    ),
  ).toHaveLength(2);
});

it('a word divided at the end of a line is whole again', () => {
  expect(texts(draw(lines(50, 700, ['The members of the com-', 'mittee agreed on it.'])))).toEqual([
    'The members of the committee agreed on it.',
  ]);
});

it('a raised number is a mark in its line', () => {
  const [block] = blocksOf(
    draw([
      { text: 'A claim', x: 50, y: 700 },
      { text: '12', x: 85, y: 704, size: 6 },
      { text: 'that needs a source', x: 95, y: 700 },
    ]),
  );
  expect(block!.text).toBe('<1>A claim</1><2>12 </2><3>that needs a source</3>');
  expect(block!.runs[1]).toMatchObject({ scale: 0.6, rise: 0.4 });
  expect(block!.lines).toHaveLength(1);
});

it('Chinese lines join without spaces, and Arabic lines are read from the right', () => {
  expect(
    texts(draw(lines(50, 700, ['这是一个很长的中文段落，', '用来测试两行文字的连接。']))),
  ).toEqual(['这是一个很长的中文段落，用来测试两行文字的连接。']);
  // the letters in reading order, each further to the left
  const words = [...'مرحبا بالعالم'];
  const drawing = draw([]);
  let space = false;
  words.forEach((text, i) => {
    if (text !== ' ')
      drawing.letters.push({
        ...{ text, x: 300 - i * 5, y: 700, advance: 5, size: 10, angle: 0 },
        ...{ object: 0, look: LOOK, space },
      });
    space = text === ' ';
  });
  const [block] = blocksOf(drawing);
  expect(block).toMatchObject({ text: 'مرحبا بالعالم', rtl: true, align: 'right' });
});
