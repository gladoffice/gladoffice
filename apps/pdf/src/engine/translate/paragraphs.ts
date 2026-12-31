// SPDX-License-Identifier: Apache-2.0
/**
 * The letters of a page put together into paragraphs (docs/spec/translate-document.md, PDFs).
 * Lengths are in points, or in the size of the text where one is multiplied with it.
 */
import { markedText, type TextRun } from '@gladoffice/i18n/translate-texts';
import type { Drawing, Letter, Look } from './letters';

/** A letter in its text's own frame: `u` along the baseline, `v` up from it. */
export interface Placed extends Letter {
  u: number;
  v: number;
  right: number;
  /** its place in the text's own order */
  order: number;
  /** how far it is raised over its line, as a footnote's number is */
  rise: number;
  /** the line drawn under it, by its object */
  under?: number;
}

export interface Line {
  letters: Placed[];
  left: number;
  right: number;
  v: number;
  size: number;
  rtl: boolean;
  /** starts with a bullet or a number, or stands beside one */
  marked: boolean;
  /** the texts on its baseline, itself included, and where the next one starts */
  row: Line[];
  limit: number;
}

export interface BlockRun extends TextRun {
  text: string;
  look: Look;
  underline: boolean;
  /** its first object */
  object: number;
  /** of the block's size */
  scale: number;
  rise: number;
  links: number[];
}

export type Align = 'left' | 'center' | 'right';

export interface Block {
  angle: number;
  lines: Line[];
  left: number;
  right: number;
  size: number;
  /** from baseline to baseline; undefined for a single line */
  leading?: number;
  /** how much further in the first line starts than the others */
  indent: number;
  align: Align;
  rtl: boolean;
  runs: BlockRun[];
  /** what draws it */
  objects: Set<number>;
  /** the marked text to translate, or null for what stays */
  text: string | null;
}

/** A gap in a line that parts two texts. */
const WIDE = 1.3;
const BULLET = /^[•◦▪▫■□●○◆◇▶►▸‣⁃∙·*➢➤✓✔❖–—-]?$/u;
const NUMBER = /^(?:\(?(?:\d{1,3}|[A-Za-z]|[ivxIVX]{1,5})[.)]|\d+(?:\.\d+)+\.?)(?=\s|$)/;
const LEADER = /^[.·•_…‥-]$/;
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\uff00-\uffef]/u;
const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}]/u;
const LETTERS = /\p{L}/gu;
const WORD = /\p{L}[\p{L}\p{M}]/u;

const middleOf = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;
const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
const near = (a: number, b: number, by: number) => Math.abs(a - b) <= by;

/** Page coordinates in a frame turned by `angle`, and back. */
export function frameOf(angle: number) {
  const turn = (angle * Math.PI) / 180;
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  return {
    into: (x: number, y: number): [u: number, v: number] => [x * c + y * s, y * c - x * s],
    out: (u: number, v: number): [x: number, y: number] => [u * c - v * s, u * s + v * c],
    cos: c,
    sin: s,
  };
}

type Rule = { from: number; to: number; at: number };
interface Rules {
  across: Rule[];
  upright: Rule[];
}

function rulesIn(drawing: Drawing, angle: number): Rules {
  const rules: Rules = { across: [], upright: [] };
  if (angle % 90) return rules;
  const { into } = frameOf(angle);
  for (const [x1, y1, x2, y2] of drawing.rules) {
    const [u1, v1] = into(x1, y1);
    const [u2, v2] = into(x2, y2);
    if (near(v1, v2, 0.5) && !near(u1, u2, 3))
      rules.across.push({ from: Math.min(u1, u2), to: Math.max(u1, u2), at: v1 });
    else if (near(u1, u2, 0.5) && !near(v1, v2, 3))
      rules.upright.push({ from: Math.min(v1, v2), to: Math.max(v1, v2), at: u1 });
  }
  return rules;
}

interface Row {
  v: number;
  letters: Placed[];
}

/** Letters on one baseline, from left to right; a letter drawn twice (a shadow) counts once. */
function rowsOf(letters: Placed[], twins: Map<Placed, number[]>): Row[] {
  const rows: Row[] = [];
  for (const letter of [...letters].sort((a, b) => b.v - a.v)) {
    const row = rows.at(-1);
    const size = Math.min(letter.size, row?.letters[0]!.size ?? 0);
    if (row && row.v - letter.v <= 0.2 * size) row.letters.push(letter);
    else rows.push({ v: letter.v, letters: [letter] });
  }
  for (const row of rows) {
    const kept: Placed[] = [];
    for (const letter of row.letters.sort((a, b) => a.u - b.u || a.order - b.order)) {
      const last = kept.at(-1);
      const twin =
        last?.text === letter.text &&
        last.object !== letter.object &&
        letter.u - last.u < 0.2 * letter.size;
      if (twin) twins.set(last, [...(twins.get(last) ?? []), letter.object]);
      else kept.push(letter);
    }
    row.letters = kept;
  }
  return rows;
}

function cut(letters: Placed[], parts: (before: Placed, letter: Placed, i: number) => boolean) {
  const out: Placed[][] = [];
  letters.forEach((letter, i) => {
    if (i && !parts(letters[i - 1]!, letter, i)) out.at(-1)!.push(letter);
    else out.push([letter]);
  });
  return out;
}

const gapOf = (a: Placed, b: Placed) => (b.u - a.right) / Math.max(a.size, b.size);

/** Puts raised and lowered small letters into the row of the word they stand at. */
function attachRaised(rows: Row[]): Row[] {
  for (const row of rows) {
    const stay: Placed[] = [];
    for (const chunk of cut(row.letters, (a, b) => gapOf(a, b) > 0.8)) {
      const [first, last] = [chunk[0]!, chunk.at(-1)!];
      const host =
        chunk.length <= 12 &&
        rows.find(
          (other) =>
            other !== row &&
            other.letters.some(
              ({ size, u, right }) =>
                first.size <= 0.8 * size &&
                row.v - other.v > -0.35 * size &&
                row.v - other.v < 0.65 * size &&
                (near(first.u, right, 0.3 * size) || near(last.right, u, 0.3 * size)),
            ) &&
            !other.letters.some(
              ({ u, right }) =>
                Math.min(right, last.right) - Math.max(u, first.u) > 0.3 * first.size,
            ),
        );
      if (host) {
        for (const letter of chunk) letter.rise = letter.v - host.v;
        host.letters = [...host.letters, ...chunk].sort((a, b) => a.u - b.u);
      } else stay.push(...chunk);
    }
    row.letters = stay;
  }
  return rows.filter(({ letters }) => letters.length);
}

/** Whether each letter is one of at least four dots or dashes that lead to a page number. */
function leadersOf(letters: Placed[]): boolean[] {
  const same = cut(letters, (a, b) => a.text !== b.text);
  return same.flatMap((run) => run.map(() => run.length >= 4 && LEADER.test(run[0]!.text)));
}

/** The dots or dashes between a text of one line and its page number. */
export function leaderAfter({ lines }: Block): Line | undefined {
  const { row, rtl } = lines[0]!;
  const next = row[row.indexOf(lines[0]!) + 1];
  return lines.length === 1 && !rtl && next && leadersOf(next.letters)[0] ? next : undefined;
}

/**
 * The letters of a line as they are read. PDFium's own order is no help from right to left: it
 * goes by the pieces a program draws.
 */
export function inOrder(letters: Placed[], rtl: boolean): Placed[] {
  if (!rtl) return letters;
  const back = [...letters].sort((a, b) => b.right - a.right || a.order - b.order);
  const isBack = back.map(({ text }) => RTL.test(text));
  const out: Placed[] = [];
  for (let i = 0; i < back.length; i++) {
    // a number or a name between is read from the left, up to its last letter
    let end = i;
    for (let k = i; k < back.length && !isBack[k]; k++)
      if (/[\p{L}\p{N}]/u.test(back[k]!.text)) end = k + 1;
    if (/[\p{L}\p{N}]/u.test(back[i]!.text) && end > i) {
      out.push(...back.slice(i, end).reverse());
      i = end - 1;
    } else out.push(back[i]!);
  }
  return out;
}

function spaced(a: Placed, b: Placed, rtl: boolean): boolean {
  if (rtl) return Math.max(gapOf(b, a), gapOf(a, b)) > 0.15;
  const gap = gapOf(a, b);
  if (CJK.test(a.text) && CJK.test(b.text)) return gap > 0.5;
  return (b.space && b.order === a.order + 1) || gap > 0.3;
}

function lineOf(letters: Placed[], v: number): Line {
  const text = letters.map((letter) => letter.text).join('');
  const rtl =
    2 * [...text].filter((letter) => RTL.test(letter)).length > (text.match(LETTERS)?.length ?? 0);
  return {
    letters,
    left: Math.min(...letters.map(({ u }) => u)),
    right: Math.max(...letters.map(({ right }) => right)),
    v,
    size: middleOf(letters.map(({ size }) => size)),
    rtl,
    marked: false,
    row: [],
    limit: Infinity,
  };
}

const plain = (line: Line) =>
  inOrder(line.letters, line.rtl)
    .map((l, i, all) => (i && spaced(all[i - 1]!, l, line.rtl) ? ' ' : '') + l.text)
    .join('');

/** The texts of a row: a bullet that has an object of its own is one of them. */
function linesOf(row: Row, { upright }: Rules): Line[] {
  const leads = leadersOf(row.letters);
  const parts = cut(row.letters, (a, b, i) => {
    const gap = gapOf(a, b);
    const height = row.v + 0.3 * b.size;
    return (
      leads[i] !== leads[i - 1] ||
      gap > WIDE ||
      (gap > 0.1 &&
        upright.some(
          ({ at, from, to }) => at > a.right - 1 && at < b.u + 1 && from < height && to > height,
        ))
    );
  });
  const lines = parts.flatMap((letters) => {
    const line = lineOf(letters, row.v);
    const [first, second] = inOrder(letters, line.rtl) as [Placed, Placed?];
    if (!second || !BULLET.test(first.text) || !spaced(first, second, line.rtl)) return [line];
    const rest = letters.filter((letter) => letter !== first);
    if (rest.some(({ object }) => object === first.object))
      return [Object.assign(line, { marked: true })];
    return [lineOf([first], row.v), lineOf(rest, row.v)].sort((a, b) => a.left - b.left);
  });
  lines.forEach((line, i) => {
    const before = line.rtl ? lines[i + 1] : lines[i - 1];
    const gap = before && (line.rtl ? before.left - line.right : line.left - before.right);
    const label = before && gap! < 4 * line.size ? plain(before) : 'none';
    line.marked ||=
      NUMBER.test(plain(line)) || BULLET.test(label) || NUMBER.exec(label)?.[0] === label;
    line.row = lines;
    const next = line.rtl ? lines[i - 1] : lines[i + 1];
    line.limit = next ? (line.rtl ? -next.right : next.left) : Infinity;
  });
  return lines;
}

const isBold = ({ letters }: Line) => letters.every(({ look }) => look.bold);

// from where a line's text starts to where it ends, whatever its direction
const start = (line: Line) => (line.rtl ? -line.right : line.left);
const end = (line: Line) => (line.rtl ? -line.left : line.right);
const wide = (line: Line) => line.right - line.left;

function firstWord({ letters, rtl, size, v }: Line): number {
  const order = inOrder(letters, rtl);
  // two, as some signs may not start a line
  if (CJK.test(order[0]!.text)) return 2 * size;
  const stop = order.findIndex((letter, i) => i > 0 && spaced(order[i - 1]!, letter, rtl));
  return wide(lineOf(stop < 0 ? order : order.slice(0, stop), v));
}

/**
 * Whether two rows are those of a table: most of the texts above had room for the first word of
 * the text under them before the next column. The lines of running text in columns are full.
 */
function areCells(above: Line[], below: Line[], down: number, pageEnd: number): boolean {
  if (above.length < 2 || above.length !== below.length) return false;
  const roomy = above.filter((line, i) => {
    const limit = Math.min(line.limit, pageEnd + line.size);
    return end(line) + firstWord(below[i]!) + 0.5 * line.size < limit;
  }).length;
  const half = above.length / 2;
  return roomy > half || (roomy === half && down > 1.35 * above[0]!.size);
}

/** Whether `line` goes on with the paragraph whose last line is above it. */
function goesOn(block: Line[], line: Line, across: Rule[], pageEnd: number): boolean {
  const last = block.at(-1)!;
  const size = Math.max(last.size, line.size);
  const down = last.v - line.v;
  if (
    line.marked ||
    line.rtl !== last.rtl ||
    !near(last.size, line.size, 0.12 * size) ||
    down < 0.7 * size ||
    down > 2.2 * size ||
    (block.length > 1 && !near(down, block.at(-2)!.v - last.v, 0.15 * size)) ||
    isBold(last) !== isBold(line) ||
    // not a line drawn under the words of the last one
    across.some(
      ({ from, to, at }) =>
        at > line.v + 0.3 * size &&
        at < last.v - 0.22 * size &&
        from < line.right &&
        to > line.left,
    )
  )
    return false;
  const shift = start(line) - start(last);
  const centred =
    !near(shift, 0, 0.5 * size) && near(start(line) + end(line), start(last) + end(last), size);
  const flush = near(end(line), end(last), 0.3 * size);
  const body = start(block[1] ?? last);
  if (!centred && !flush) {
    if (start(line) > body + 0.8 * size && !(block.length === 1 && last.marked)) return false;
    if (block.length > 1 && start(line) < body - 0.8 * size) return false;
  }
  const word = firstWord(line);
  const room = centred
    ? Math.max(...block.map(wide), wide(line)) - wide(last)
    : Math.max(...block.map(end), end(line)) - end(last);
  if (room > word + 0.25 * size) return false;
  if (areCells(last.row, line.row, down, pageEnd)) return false;
  // items set apart
  const limit = Math.min(last.limit, pageEnd + size);
  return !(block.length === 1 && down > 1.6 * size && end(last) + word + size < limit);
}

function alignOf(lines: Line[], rtl: boolean, margin: number, page: [number, number]): Align {
  const size = lines[0]!.size;
  const [left, right] = [lines[0]!.left, lines[0]!.right];
  if (lines.length === 1) {
    const [from, to] = page;
    // a cell of a table may stand in the middle of the page by chance
    const alone = lines[0]!.row.length === 1;
    if (alone && !rtl && left > margin + 2 * size && near(left + right, from + to, size))
      return 'center';
    return rtl ? 'right' : 'left';
  }
  const lefts = lines.map((line) => line.left);
  const rights = lines.map((line) => line.right);
  const even = (values: number[]) => spread(values) <= 0.5 * size;
  if (rtl) return even(rights.slice(1)) ? 'right' : even(lefts) ? 'left' : 'center';
  // with two lines, the second one tells an indent of the first from centred text
  if (even(lefts) || (lines.length > 2 && even(lefts.slice(1)))) return 'left';
  if (even(rights)) return lines.length > 2 || left < lines[1]!.left ? 'right' : 'left';
  return even(lines.map((line) => (line.left + line.right) / 2)) ? 'center' : 'left';
}

function runsOf(block: Pick<Block, 'lines' | 'rtl' | 'size'>, targets: string[]): BlockRun[] {
  const runs: BlockRun[] = [];
  let key = '';
  let before: Placed | undefined;
  for (const line of block.lines)
    inOrder(line.letters, line.rtl).forEach((letter, i) => {
      const { look, under, rise, link } = letter;
      const scale = near(letter.size, block.size, 0.12 * block.size) ? 1 : letter.size / block.size;
      const raised = Math.abs(rise) > 0.1 * block.size ? rise / block.size : 0;
      const target = link === undefined ? '' : targets[link]!;
      const own = JSON.stringify([look, !!under, scale.toFixed(1), raised.toFixed(1), target]);
      const last = runs.at(-1);
      let space = false;
      if (before && last) {
        if (i) space = spaced(before, letter, line.rtl);
        else if (/[-\u00ad]$/.test(last.text)) {
          if (/\p{Ll}[-\u00ad]$/u.test(last.text) && /\p{Ll}/u.test(letter.text))
            last.text = last.text.slice(0, -1);
        } else space = !(CJK.test(before.text) && CJK.test(letter.text));
        if (space) last.text += ' ';
      }
      if (last && own === key) last.text += letter.text;
      else
        runs.push({
          text: letter.text,
          look,
          underline: !!under,
          object: letter.object,
          scale,
          rise: raised,
          links: [],
          ...(target ? { link: true } : {}),
        });
      const { links } = runs.at(-1)!;
      if (link !== undefined && !links.includes(link)) links.push(link);
      key = own;
      before = letter;
    });
  return runs.filter(({ text }) => text);
}

function blockOf(
  lines: Line[],
  angle: number,
  drawing: Drawing,
  targets: string[],
  twins: Map<Placed, number[]>,
  margin: number,
): Block {
  const letters = lines.flatMap((line) => line.letters);
  const size = middleOf(letters.map((letter) => letter.size));
  const { rtl } = lines[0]!;
  const { into } = frameOf(angle);
  const { page } = drawing;
  const [from, to] = [into(page.left, page.bottom)[0], into(page.right, page.top)[0]];
  const objects = new Set(
    letters.flatMap((letter) => [
      letter.object,
      ...(twins.get(letter) ?? []),
      ...(letter.under === undefined ? [] : [letter.under]),
    ]),
  );
  for (const { object, box } of drawing.silent) {
    const [u, v] = into((box.left + box.right) / 2, (box.top + box.bottom) / 2);
    if (lines.some((l) => u > l.left && u < l.right && v > l.v - 0.3 * size && v < l.v + size))
      objects.add(object);
  }
  const runs = runsOf({ lines, rtl, size }, targets);
  const text = markedText(runs);
  const all = runs.map((run) => run.text).join('');
  const stays =
    letters.some((letter) => !letter.text) ||
    !(WORD.test(all) || CJK.test(all)) ||
    // text from top to bottom
    (lines.length > 2 && lines.every((line) => line.letters.length === 1));
  const second = lines[1];
  return {
    angle,
    lines,
    left: Math.min(...lines.map((line) => line.left)),
    right: Math.max(...lines.map((line) => line.right)),
    size,
    ...(second ? { leading: (lines[0]!.v - lines.at(-1)!.v) / (lines.length - 1) } : {}),
    indent: !second ? 0 : rtl ? second.right - lines[0]!.right : lines[0]!.left - second.left,
    align: alignOf(lines, rtl, margin, [Math.min(from, to), Math.max(from, to)]),
    rtl,
    runs,
    objects,
    text: stays ? null : text,
  };
}

/** The lines drawn under words, which go and come with them. */
function underline(rows: Row[], drawing: Drawing, angle: number): void {
  if (angle) return;
  for (const { object, box } of drawing.dashes)
    for (const { v, letters } of rows) {
      const size = letters[0]!.size;
      if (box.top > v + 0.02 * size || box.bottom < v - 0.3 * size) continue;
      if (box.top - box.bottom > 0.15 * size) continue;
      const over = letters.filter((l) => l.u > box.left - 1 && l.right < box.right + 1);
      const wide = over.length && over.at(-1)!.right - over[0]!.u;
      if (wide && wide > box.right - box.left - size)
        for (const letter of over) letter.under = object;
    }
}

/** Whether a letter of the block has no name, so that it cannot be drawn anew. */
export const isUnnamed = ({ lines }: Block) =>
  lines.some(({ letters }) => letters.some(({ text }) => !text));

/** The words of a block that is not offered for translation; '' for a number or a sign. */
export function wordsKept({ text, runs }: Block): string {
  const all = text === null ? runs.map((run) => run.text).join('') : '';
  return WORD.test(all) || CJK.test(all) ? all.trim() : '';
}

/** `some` and every block that shares an object with one of them. */
export function sharing(blocks: readonly Block[], some: readonly Block[]): Set<Block> {
  const found = new Set(some);
  // a set takes in what is added while it is walked
  for (const { objects } of found)
    for (const block of blocks)
      if (!found.has(block) && [...block.objects].some((object) => objects.has(object)))
        found.add(block);
  return found;
}

/**
 * Every text of the page as blocks, in the order the page draws them. `targets` tells where each
 * link of the page goes: a link that several boxes make is one.
 */
export function blocksOf(drawing: Drawing, targets: string[] = []): Block[] {
  const angles = new Map<number, (Letter & { order: number })[]>();
  drawing.letters.forEach((letter, order) => {
    const same = angles.get(letter.angle);
    if (same) same.push({ ...letter, order });
    else angles.set(letter.angle, [{ ...letter, order }]);
  });
  const blocks: Block[] = [];
  for (const [angle, letters] of angles) {
    const { into } = frameOf(angle);
    const rules = rulesIn(drawing, angle);
    const twins = new Map<Placed, number[]>();
    const placed = letters.map((letter): Placed => {
      const [u, v] = into(letter.x, letter.y);
      return { ...letter, u, v, right: u + letter.advance, rise: 0 };
    });
    // the box of a letter at a slant tells nothing: it goes to the next one of its text
    if (angle % 90)
      placed.forEach((letter, i) => {
        const next = placed[i + 1];
        const goes = next?.object === letter.object ? next.u - letter.u : 0;
        letter.right = letter.u + (goes > 0 && goes < 1.2 * letter.size ? goes : 0.5 * letter.size);
      });
    const rows = attachRaised(rowsOf(placed, twins));
    underline(rows, drawing, angle);
    const lines = rows.flatMap((row) => linesOf(row, rules));
    const pageEnd = Math.max(...lines.map((line) => (line.rtl ? -line.left : line.right)));
    const margin = Math.min(...lines.map((line) => line.left));
    const groups: Line[][] = [];
    const groupOf = new Map<Line, Line[]>();
    for (const line of lines) {
      let above: Line | undefined;
      for (const other of groupOf.keys())
        if (
          other.v > line.v + 0.2 * line.size &&
          Math.min(other.right, line.right) - Math.max(other.left, line.left) > 0.1 * line.size &&
          (!above || other.v < above.v)
        )
          above = other;
      const group = above && groupOf.get(above);
      if (group?.at(-1) === above && group && goesOn(group, line, rules.across, pageEnd)) {
        group.push(line);
        groupOf.set(line, group);
      } else {
        groups.push([line]);
        groupOf.set(line, groups.at(-1)!);
      }
    }
    for (const group of groups) blocks.push(blockOf(group, angle, drawing, targets, twins, margin));
  }
  // a text that cannot be read cannot be drawn anew either, so what shares an object with it stays
  for (const block of sharing(blocks, blocks.filter(isUnnamed))) block.text = null;
  const first = ({ lines }: Block) => Math.min(...lines[0]!.letters.map(({ order }) => order));
  return blocks.sort((a, b) => first(a) - first(b));
}
