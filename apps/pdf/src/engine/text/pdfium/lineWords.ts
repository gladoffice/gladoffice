// SPDX-License-Identifier: Apache-2.0
import type { TextRun } from '@/engine/text/model/TextRun';

/** A letter as the page draws it: its object, its pen place and its right edge. */
export interface DrawnLetter {
  text: string;
  ptr: number;
  x: number;
  right: number;
}

/** A word of a line: where it begins in the text, its pen place and its right edge. */
export interface Word {
  at: number;
  x: number;
  right: number;
}

export type LettersByObject = Map<number, DrawnLetter[]>;

export function byObject(letters: DrawnLetter[]): LettersByObject {
  const map: LettersByObject = new Map();
  for (const letter of letters) {
    const own = map.get(letter.ptr);
    if (own) own.push(letter);
    else map.set(letter.ptr, [letter]);
  }
  return map;
}

const WIDE = /^[\u3000-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/;
/** The space between two texts put on one line: none within Chinese and Japanese. */
export const glueOf = (above: string, below: string): string =>
  /\s$/.test(above) || (WIDE.test(above.slice(-1)) && WIDE.test(below)) ? '' : ' ';

/** `text` without spaces and control characters. */
export const inkOf = (text: string): string =>
  text
    // a hyphen at a line end, which PDFium reads as "-" elsewhere
    .replaceAll('\u0002', '-')
    .replace(/[\u00ad\ufffe]/g, '-')
    .replace(/[\s\p{C}]+/gu, '');

export const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
/** A Chinese or Japanese character is a word, with the punctuation that stays beside it. */
const WORD =
  /[\p{Ps}\p{Pi}]*[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff][\p{Pe}\p{Pf}\p{Po}\u30fc]*|[^\s\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]+/gu;

/**
 * The words of a line, placed by the letters its objects draw. Null when these are not the letters
 * of `text` in its order, and for right-to-left text.
 */
export function wordsOf(text: string, ptrs: number[], letters: LettersByObject): Word[] | null {
  const drawn = ptrs.flatMap((ptr) =>
    (letters.get(ptr) ?? []).flatMap((letter) =>
      [...inkOf(letter.text)].map((ch) => ({ ch, letter })),
    ),
  );
  if (RIGHT_TO_LEFT.test(text) || drawn.map(({ ch }) => ch).join('') !== inkOf(text)) return null;
  let next = 0;
  return [...text.matchAll(WORD)].flatMap(({ 0: word, index }) => {
    const own = drawn.slice(next, (next += [...inkOf(word)].length)).map(({ letter }) => letter);
    if (!own.length) return [];
    return [{ at: index, x: own[0]!.x, right: Math.max(...own.map(({ right }) => right)) }];
  });
}

const MIN_WIDTH_EM = 12;
const CELL_GAP_EM = 2.5;
const LIST_MARK = /^\s*(?:[\p{P}\p{S}\p{Co}]|\(?\w{1,3}[.)]|\d+(?:\.\d+)+\.?)(?:\s|$)/u;
const LEADER_DOTS = /([.·…_])(?:\s?\1){3}/;

/**
 * Mark the lines of a paragraph that begin where the document broke the line above for its width: the
 * first word had no room there. Such a line may take in what no longer fits above. In doubt a line
 * end is meant as it is, as in cells, lists, contents and after a hyphen.
 */
export function markSoftStarts(run: TextRun, letters: LettersByObject): void {
  const em = run.fontSize;
  const slots = run.paragraphLineSlots;
  const texts = run.text.split('\n');
  const lines = slots.map(({ mergedFromPtrs }, i) => {
    const text = texts[i] ?? '';
    const words = LEADER_DOTS.test(text) ? null : wordsOf(text, mergedFromPtrs, letters);
    const cells = words?.some(({ x }, k) => k > 0 && x - words[k - 1]!.right > CELL_GAP_EM * em);
    return cells || !words?.length ? null : words;
  });
  const words = lines.flatMap((line) => line ?? []);
  const edge = Math.max(...words.map(({ right }) => right));
  if (edge - Math.min(...words.map(({ x }) => x)) < MIN_WIDTH_EM * em) return;
  lines.forEach((line, i) => {
    const above = lines[i - 1];
    if (!line || !above) return;
    if (/[-\u2010\u2011]$/.test(inkOf(texts[i - 1]!)) || LIST_MARK.test(texts[i]!)) return;
    const { x, right } = line[0]!;
    // an indented line begins a paragraph, unless it hangs from a list mark
    if (x > above[0]!.x + 0.5 * em && !LIST_MARK.test(texts[i - 1]!)) return;
    slots[i]!.softStart = above.at(-1)!.right + 0.2 * em + right - x > edge;
  });
}

/** What each object of a line draws of its text; null when their letters are not those of `text`. */
export function objectTexts(
  text: string,
  ptrs: number[],
  letters: LettersByObject,
): { at: number; text: string }[] | null {
  const inks = ptrs.map((ptr) => inkOf((letters.get(ptr) ?? []).map((l) => l.text).join('')));
  if (inks.join('') !== inkOf(text)) return null;
  const places = [...text].flatMap((ch, i, all) => {
    const at = all.slice(0, i).join('').length;
    return [...inkOf(ch)].flatMap((ink) => Array.from(ink, (_, k) => at + k));
  });
  let next = 0;
  return inks.map((ink) => {
    const at = places[next] ?? text.length;
    next += ink.length;
    return { at, text: ink && text.slice(at, places[next - 1]! + 1) };
  });
}
