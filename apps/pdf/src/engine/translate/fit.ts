// SPDX-License-Identifier: Apache-2.0
/** A translation laid out in the place of its paragraph (docs/spec/translate-document.md, PDFs, Fit). */
import type { TranslatedPart } from '@gladoffice/i18n/translate-texts';
import { directionRuns, type EmbeddedText, type TextFace } from '../fonts/embedded-text';
import type { Rect } from '../pdfium/links';
import { wrap } from '../pdfium/missing-text';
import { inOrder, type Block, type BlockRun, type Line, type Placed } from './paragraphs';

/** Text in one format, to draw at a point of its block's frame. */
export interface Piece {
  run: BlockRun;
  u: number;
  v: number;
  size: number;
  /** its length on the page */
  width: number;
  /** how much wider than it is by itself */
  stretch: number;
  show(size: string): string;
}

export interface Fitted {
  pieces: Piece[];
  scale: number;
  overflows: boolean;
  box: Rect;
}

export interface Setting {
  fonts: EmbeddedText;
  rtl: boolean;
  face(run: BlockRun): TextFace;
}

const SMALLEST = 0.6;
const SMALLEST_POINTS = 4;
const ASCENT = 0.8;
const DESCENT = 0.25;
const LEADING = 1.2;
/** Scripts that write words without spaces: a line may break between two letters. */
const UNSPACED =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

export const boxOf = ({ left, right, lines, size }: Block): Rect => ({
  left,
  right,
  top: lines[0]!.v + ASCENT * size,
  bottom: lines.at(-1)!.v - DESCENT * size,
});

/** The free place around a block: `others` is what stands on the page, `page` where text may go. */
function roomOf(block: Block, others: readonly Rect[], page: Rect, column: number) {
  const box = boxOf(block);
  const { size } = block;
  const sides = others.filter(({ top, bottom }) => bottom < box.top - 1 && top > box.bottom + 1);
  const right = sides
    .filter((o) => o.left > box.right - 0.1 * size)
    .map((o) => o.left - (o.right > o.left ? 0.5 : 0.25) * size);
  const left = sides
    .filter((o) => o.right < box.left + 0.1 * size)
    .map((o) => o.right + (o.right > o.left ? 0.5 : 0.25) * size);
  return {
    left: Math.min(box.left, Math.max(page.left, ...left)),
    right: Math.max(box.right, Math.min(page.right, column, ...right)),
    floor(from: number, to: number) {
      const below = others.filter(
        (o) => o.top < box.bottom + 0.1 * size && o.left < to && o.right > from,
      );
      const next = Math.max(...below.map(({ top }) => (top + box.bottom) / 2));
      return Math.min(box.bottom, Math.max(page.bottom, next));
    },
  };
}

function piecesOf(
  text: string,
  spans: readonly { start: number; end: number; run: BlockRun }[],
  [from, to]: [number, number],
  { fonts, rtl, face }: Setting,
) {
  const base = rtl ? 'rtl' : 'ltr';
  return directionRuns(text, from, to, base).flatMap(({ start, end, direction }) => {
    const parts = spans
      .filter((span) => span.start < end && span.end > start)
      .map(({ run, ...span }) => {
        const [a, b] = [Math.max(start, span.start), Math.min(end, span.end)];
        const { width, show } = fonts.line(text, a, b, face(run), base);
        return { run, width: width * run.scale, show };
      });
    return direction === 'rtl' ? parts.reverse() : parts;
  });
}

/**
 * `column`: how far the paragraphs that start where this one does go; `largest`: the part of its
 * size to begin with.
 */
export function fit(
  block: Block,
  parts: readonly TranslatedPart[],
  setting: Setting,
  others: readonly Rect[],
  page: Rect,
  column = Infinity,
  largest = 1,
): Fitted {
  const { size, lines, angle } = block;
  let text = '';
  const spans = parts.flatMap(({ run, text: words = '' }) => {
    const start = text.length;
    text += words.normalize();
    return [{ start, end: text.length, run: block.runs[run]! }];
  });
  text = text.trimEnd();
  const turned = setting.rtl !== block.rtl;
  const align =
    turned && block.align !== 'center'
      ? ({ left: 'right', right: 'left' } as const)[block.align]
      : block.align;
  // beside a text that stands at another angle nothing is known to be free
  const room = roomOf(block, others, page, column);
  let { left, right } = block;
  if (lines.length === 1 && !(angle % 90)) {
    const half = Math.min((left + right) / 2 - room.left, room.right - (left + right) / 2);
    if (align === 'center') [left, right] = [(left + right) / 2 - half, (left + right) / 2 + half];
    else if (align === 'left' || (turned && block.align === 'left')) right = room.right;
    else left = room.left;
  }
  const floor = angle % 90 ? boxOf(block).bottom : room.floor(left, right);
  const first = Math.max(0, block.indent);
  const rest = Math.max(0, -block.indent);
  const inward = align === 'center' ? 0 : rest;
  const width = right - left - inward;
  const indent = align === 'center' ? 0 : first - rest;
  const top = lines[0]!.v;
  const leading = block.leading ?? LEADING * size;

  let scale = largest;
  let laid: ReturnType<typeof wrap>;
  let overflows: boolean;
  for (;;) {
    const at = size * scale;
    const measure = {
      line: (_: string, start: number, end: number) => ({
        width:
          piecesOf(text, spans, [start, end], setting).reduce((sum, p) => sum + p.width, 0) +
          (start ? 0 : indent / at),
      }),
    };
    laid = wrap(measure, text, (width + 0.01) / at);
    const last = top - (laid.length - 1) * leading * scale;
    const torn = laid.some(
      ({ start }) =>
        start > 0 &&
        /\p{L}/u.test(text[start - 1]!) &&
        /\p{L}/u.test(text[start]!) &&
        !UNSPACED.test(text[start]!),
    );
    overflows =
      torn ||
      laid.some((line) => line.width * at > width + 1) ||
      (laid.length > lines.length && last - DESCENT * at < floor - 0.5);
    const smaller = Math.round((scale - 0.05) * 100) / 100;
    if (!overflows || smaller < SMALLEST || smaller * size < SMALLEST_POINTS) break;
    scale = smaller;
  }

  const at = size * scale;
  const pieces: Piece[] = [];
  laid.forEach((line, i) => {
    const drawn = piecesOf(text, spans, [line.start, line.end], setting);
    const own = drawn.reduce((sum, piece) => sum + piece.width, 0) * at;
    const inset = align === 'center' ? 0 : i ? rest : first;
    let u =
      align === 'left'
        ? left + inset
        : align === 'right'
          ? right - inset - own
          : (left + right - own) / 2;
    const v = top - i * leading * scale;
    for (const { run, width: wide, show } of drawn) {
      const own = { size: at * run.scale, width: wide * at, stretch: 1, show };
      if (wide) pieces.push({ run, u, v: v + run.rise * at, ...own });
      u += wide * at;
    }
  });
  return {
    pieces,
    scale,
    overflows,
    box: {
      left: Math.min(...pieces.map(({ u }) => u)),
      right: Math.max(...pieces.map(({ u, width }) => u + width)),
      top: top + ASCENT * at,
      bottom: top - (laid.length - 1) * leading * scale - DESCENT * at,
    },
  };
}

/**
 * A text that stays, drawn anew because it shares an object with one that is replaced: every
 * stretch of it where it was, and as long as it was. `starts`: from where on a leader is drawn.
 */
export function again(
  block: Block,
  { fonts, face }: Setting,
  starts: ReadonlyMap<Line, number>,
): Piece[] {
  return block.lines.flatMap((line) => {
    const { letters, rtl, v } = line;
    const from = starts.get(line) ?? -Infinity;
    const order = inOrder(letters, rtl).filter(({ u }) => u >= from);
    const stretches: Placed[][] = [];
    for (const letter of order) {
      const last = stretches.at(-1)?.at(-1);
      const gap = last && Math.max(letter.u - last.right, last.u - letter.right);
      if (
        last &&
        gap! < 0.15 * letter.size &&
        last.look === letter.look &&
        last.rise === letter.rise
      )
        stretches.at(-1)!.push(letter);
      else stretches.push([letter]);
    }
    return stretches.map((stretch): Piece => {
      const [{ look, size, rise, object }] = stretch as [Placed];
      const text = stretch.map((letter) => letter.text).join('');
      const none = { underline: false, links: [], scale: 1, rise: 0 };
      const run: BlockRun = { text, look, object, ...none };
      const u = Math.min(...stretch.map((letter) => letter.u));
      const width = Math.max(...stretch.map(({ right }) => right)) - u;
      const drawn = fonts.line(text, 0, text.length, face(run));
      const stretched = drawn.width ? width / (drawn.width * size) : 1;
      return { run, u, v: v + rise, size, width, stretch: stretched, show: drawn.show };
    });
  });
}
