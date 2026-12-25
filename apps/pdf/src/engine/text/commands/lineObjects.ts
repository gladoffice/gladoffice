// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
import type { EditorDocument } from '@/engine/text/model/EditorDocument';
import type { Page } from '@/engine/text/model/Page';
import type { ParagraphLineSlot, TextRun } from '@/engine/text/model/TextRun';
import { cloneParagraphLineSlot as cloneSlot } from '@/engine/text/model/TextRun';
import { readFill, readFontSize, readMatrix } from '@/engine/text/pdfium/PdfiumTextReader';
import { fallbackFamilyFor, fallbackFontIdFor } from '@/engine/text/util/fontCapability';
import {
  emitTextLine,
  inkFromRun,
  onPageAdvanceEm,
  visibleLetters,
  warmOnPageAdvances,
} from './editTextHelpers';
import {
  buildSlotMerged,
  diffSpan,
  measureWhitespaceAdvancePt,
  moveOriginal,
  objFontPtr,
  objOriginX,
  planLine,
  removeOriginal,
  type ParagraphEditPlan,
} from './partialEdit';

/** A line's objects with the text they draw. */
interface Line {
  slot: ParagraphLineSlot;
  text: string;
}

/**
 * The first half of an edit that changes how many lines `run` has: every object goes to the line it
 * is in from now on, with its font and colour (docs/spec/pdf-reading-ui.md). The plan then turns
 * the text of these lines into `nextLines`, as in an edit within a line. `inserted` are the
 * objects made here; `lettersLost` says that no font could draw an object again that a break
 * goes through.
 */
export function relayLines(
  doc: EditorDocument,
  page: Page,
  run: TextRun,
  prevLines: string[],
  nextLines: string[],
  lineHeight: number,
  fallbackFamily: string,
): { plan: ParagraphEditPlan; inserted: number[]; lettersLost: boolean } {
  const m = doc.module;
  const slots = run.paragraphLineSlots;
  const leftX = slots[0]?.matrixE ?? run.matrix.e;
  const top = slots[0]?.baselineY ?? run.matrix.f;
  const match = lineLCS(prevLines, nextLines);
  const baselines = keptLeadingBaselines(nextLines.length, match, slots, top, lineHeight);
  const inserted: number[] = [];
  let lettersLost = false;
  // before any object is gone: the advances are measured on the page
  warmOnPageAdvances(m, page.pagePtr);

  const originOf = (slot: ParagraphLineSlot, k: number) =>
    objOriginX(m, slot.mergedFromPtrs[k] ?? 0) ?? slot.mergedFromBounds[k]?.x ?? slot.matrixE;
  const rightOf = (slot: ParagraphLineSlot) => slot.mergedFromBounds.at(-1)?.right ?? slot.matrixE;
  const farRight = Math.max(...slots.map(rightOf));
  /** Whether line `i` ends where it does because the next word had no room, not as an item of a list. */
  const runsOn = (i: number): boolean => {
    const [slot, after] = [slots[i]!, slots[i + 1]];
    if (slot.runsOn !== undefined || !after) return !!slot.runsOn;
    if (Math.abs(after.matrixE - slot.matrixE) > 0.5) return false;
    const text = prevLines[i + 1]!.trim();
    const [word] = text.split(/\s/) as [string];
    // the items of a list, and the cells of a column, may all be as long
    if (/^(?:[\p{P}\p{S}]|\w{1,3}[.)])$/u.test(word)) return false;
    if (farRight - slot.matrixE < 12 * slot.fontSize) return false;
    const letter = (rightOf(after) - after.matrixE) / Math.max(1, text.length);
    return rightOf(slot) + letter * (1 + word.length) > farRight;
  };
  const spaces = (count: number, slot: ParagraphLineSlot) => {
    const font = slot.mergedFromPtrs.map((ptr) => objFontPtr(m, ptr)).find(Boolean) ?? 0;
    const em = onPageAdvanceEm(m, page.pagePtr, font, ' ');
    const space =
      em === null
        ? measureWhitespaceAdvancePt(' ', fallbackFamily, slot.fontSize)
        : em * slot.fontSize;
    return count * (space + run.charSpacingPt);
  };

  /** Move the objects `which` of `from` to the line `to`, whose text has that of `from` at `start`. */
  const take = (
    to: ParagraphLineSlot,
    from: ParagraphLineSlot,
    which: number[],
    dx: number,
    start: number,
  ) => {
    const dy = to.baselineY - from.baselineY;
    for (const k of which) {
      const ptr = from.mergedFromPtrs[k]!;
      if (Math.abs(dx) > 0.001 || Math.abs(dy) > 0.001) moveOriginal(m, ptr, dx, dy);
      const { x, right } = from.mergedFromBounds[k]!;
      to.mergedFromPtrs.push(ptr);
      to.mergedFromTexts.push(from.mergedFromTexts[k]!);
      to.mergedFromBounds.push({ x: x + dx, right: right + dx });
      to.mergedFromCharStarts.push(from.mergedFromCharStarts[k]! + start);
    }
  };

  /** The old lines from `first` to before `end` as one, a space between them. */
  const join = (first: number, end: number, y: number): Line => {
    const slot = { ...withoutObjects(slots[first]!), baselineY: y, runsOn: runsOn(end - 1) };
    let text = '';
    for (let i = first; i < end; i++) {
      const from = slots[i]!;
      let dx = 0;
      if (i > first) {
        text += ' ';
        const pen = slot.mergedFromBounds.at(-1)?.right ?? slot.matrixE;
        const gap = text.length - text.trimEnd().length + (from.mergedFromCharStarts[0] ?? 0);
        dx = pen + spaces(gap, slot) - originOf(from, 0);
        if (nextLines.length < prevLines.length)
          slot.joinedShift ??= from.matrixE - slots[first]!.matrixE;
      }
      take(slot, from, [...from.mergedFromPtrs.keys()], dx, text.length);
      text += prevLines[i]!;
    }
    return { slot, text };
  };

  /**
   * `line` up to character `at`, and the rest on a line of its own. An object with letters of both
   * is drawn anew as two, in its own font and colour.
   */
  const breakAt = ({ slot, text }: Line, at: number, x: number, y: number): [Line, Line] => {
    const head = { ...withoutObjects(slot), runsOn: false };
    const tail = { ...withoutObjects(slot), matrixE: x, baselineY: y };
    const starts = slot.mergedFromCharStarts;
    const endOf = (k: number) => starts[k]! + slot.mergedFromTexts[k]!.length;
    const across = [...starts.keys()].find((k) => starts[k]! < at && endOf(k) > at);
    const before = [...starts.keys()].filter((k) => starts[k]! < at && k !== across);
    const after = [...starts.keys()].filter((k) => starts[k]! >= at);
    take(head, slot, before, 0, 0);
    let dx = x + spaces((starts[after[0]!] ?? at) - at, slot) - originOf(slot, after[0]!);
    if (across !== undefined) {
      const ptr = slot.mergedFromPtrs[across]!;
      const from = starts[across]!;
      const left = text.slice(from, at);
      const right = text.slice(at, endOf(across));
      const halves = [
        drawAnew(doc, page, run, ptr, head, left, originOf(slot, across), from),
        drawAnew(doc, page, run, ptr, tail, right, x, 0),
      ];
      inserted.push(...halves.flatMap((made) => made ?? []));
      lettersLost ||= halves.includes(null);
      removeOriginal(m, page.pagePtr, ptr);
      dx = (tail.mergedFromBounds.at(-1)?.right ?? x) - slot.mergedFromBounds[across]!.right;
    }
    take(tail, slot, after, dx, -at);
    return [
      { slot: head, text: text.slice(0, at) },
      { slot: tail, text: text.slice(at) },
    ];
  };

  // the lines that stay go first, so that nothing is drawn over them
  const lines: Line[] = [];
  for (const [next, prev] of match) lines[next] = join(prev, prev + 1, baselines[next]!);
  const kept: [number, number][] = [...match].reverse();
  let [next, prev] = [0, 0];
  for (const [nextEnd, prevEnd] of [...kept, [nextLines.length, slots.length] as const]) {
    if (next === nextEnd) {
      for (const slot of slots.slice(prev, prevEnd))
        for (const ptr of slot.mergedFromPtrs) if (ptr) removeOriginal(m, page.pagePtr, ptr);
    } else if (prev < prevEnd) {
      lines[next] = join(prev, prevEnd, baselines[next]!);
      const last = nextEnd - 1;
      if (last > next) {
        const span = diffSpan(lines[next]!.text, nextLines.slice(next, nextEnd).join('\n'));
        const x = slots[last]?.matrixE ?? leftX;
        [lines[next], lines[last]] = breakAt(lines[next]!, span.prevEnd, x, baselines[last]!);
      }
    }
    [next, prev] = [nextEnd + 1, prevEnd + 1];
  }
  for (let i = 0; i < nextLines.length; i++) {
    const x = nextLines[i] ? (slots[i]?.matrixE ?? leftX) : leftX;
    // seeded from the line above, so the new line keeps the paragraph's font
    const seed = lines[i - 1]?.slot ?? slots[0];
    lines[i] ??= { slot: emptySlot(baselines[i]!, x, run, fallbackFamily, seed), text: '' };
  }

  const plan: ParagraphEditPlan = {
    perSlot: lines.flatMap(({ slot, text }, i) => {
      const nextLine = nextLines[i]!;
      const last = slot.mergedFromCharStarts.at(-1) ?? text.length;
      // the space at a break may stay in its object, which is then not drawn anew
      const onlySpaceGoes = text !== nextLine && text.trimEnd() === nextLine;
      if (onlySpaceGoes && last < nextLine.length) {
        slot.mergedFromTexts.push(slot.mergedFromTexts.pop()!.slice(0, nextLine.length - last));
        return [];
      }
      return text === nextLine
        ? []
        : [{ slotIdx: i, plan: planLine(run, slot, text, nextLine), nextLine }];
    }),
    nextLines,
    prevSlots: slots.map(cloneSlot),
  };
  run.paragraphLineSlots = lines.map(({ slot }) => slot);
  return { plan, inserted, lettersLost };
}

/**
 * Draw `text` at `x` of `line` as `ptr` looks; it is the text of `line` from `start`. Nothing is
 * drawn, and the result is null, when no font at hand has all its letters.
 */
function drawAnew(
  doc: EditorDocument,
  page: Page,
  run: TextRun,
  ptr: number,
  line: ParagraphLineSlot,
  text: string,
  x: number,
  start: number,
): number[] | null {
  const m = doc.module;
  const texts: string[] = [];
  const shortened = new Set<number>();
  const count = m.FPDFPage_CountObjects(page.pagePtr);
  let made: number[] = [];
  try {
    made = emitTextLine({
      doc,
      page,
      text,
      x,
      y: line.baselineY,
      fontSize: readFontSize(m, ptr, readMatrix(m, ptr)),
      fill: readFill(m, ptr),
      ...inkFromRun(run),
      originalFontPtr: objFontPtr(m, ptr),
      originalFontSubset: line.fontSubset,
      charSpacingPt: run.charSpacingPt,
      fallbackFamily: fallbackFamilyFor(run.fontId),
      outTexts: texts,
      shortened,
    });
  } catch {
    // a letter that no font has, after others were drawn
    texts.length = 0;
  }
  if (
    visibleLetters(texts.join('')) !== visibleLetters(text) ||
    made.some((p) => shortened.has(p))
  ) {
    for (let i = m.FPDFPage_CountObjects(page.pagePtr) - 1; i >= count; i--) {
      const drawn = m.FPDFPage_GetObject(page.pagePtr, i);
      if (m.FPDFPage_RemoveObject(page.pagePtr, drawn)) m.FPDFPageObj_Destroy(drawn);
    }
    return null;
  }
  const built = buildSlotMerged(m, made, text, x, texts);
  line.mergedFromPtrs.push(...built.ptrs);
  line.mergedFromTexts.push(...built.texts);
  line.mergedFromBounds.push(...built.bounds);
  line.mergedFromCharStarts.push(...built.charStarts.map((c) => c + start));
  return made;
}

/**
 * Draw every object of `slot` that has several words anew, a word an object, so that it can wrap;
 * one whose letters cannot be drawn anew stays whole.
 */
export function wordByWord(
  doc: EditorDocument,
  page: Page,
  run: TextRun,
  slot: ParagraphLineSlot,
): { slot: ParagraphLineSlot; inserted: number[] } {
  const m = doc.module;
  const line = withoutObjects(slot);
  const inserted: number[] = [];
  let dx = 0;
  slot.mergedFromPtrs.forEach((ptr, k) => {
    const text = slot.mergedFromTexts[k]!;
    const start = slot.mergedFromCharStarts[k]!;
    const { x, right } = slot.mergedFromBounds[k]!;
    const left = (objOriginX(m, ptr) ?? x) + dx;
    const drawn = /\S\s+\S/.test(text)
      ? drawAnew(doc, page, run, ptr, line, text, left, start)
      : null;
    if (!drawn) {
      if (Math.abs(dx) > 0.001) moveOriginal(m, ptr, dx);
      line.mergedFromPtrs.push(ptr);
      line.mergedFromTexts.push(text);
      line.mergedFromBounds.push({ x: x + dx, right: right + dx });
      line.mergedFromCharStarts.push(start);
      return;
    }
    inserted.push(...drawn);
    removeOriginal(m, page.pagePtr, ptr);
    dx = (line.mergedFromBounds.at(-1)?.right ?? right) - right;
  });
  return { slot: line, inserted };
}

const withoutObjects = (slot: ParagraphLineSlot): ParagraphLineSlot => ({
  ...slot,
  mergedFromPtrs: [],
  mergedFromTexts: [],
  mergedFromBounds: [],
  mergedFromCharStarts: [],
});

/** LCS over lines: maps next-line index -> matched prev-line index, last line first. */
function lineLCS(a: string[], b: string[]): Map<number, number> {
  const m = a.length;
  const n = b.length;
  const dp: Int32Array[] = new Array(m + 1);
  for (let i = 0; i <= m; i++) dp[i] = new Int32Array(n + 1);
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] =
        a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }
  const map = new Map<number, number>();
  let i = m;
  let j = n;
  while (i > 0 && j > 0) {
    if (a[i - 1] === b[j - 1]) {
      map.set(j - 1, i - 1);
      i--;
      j--;
    } else if (dp[i - 1][j] >= dp[i][j - 1]) {
      i--;
    } else {
      j--;
    }
  }
  return map;
}

function keptLeadingBaselines(
  lineCount: number,
  match: Map<number, number>,
  slots: ParagraphLineSlot[],
  topBaseline: number,
  lineHeight: number,
): number[] {
  const out: number[] = [];
  let y = topBaseline;
  for (let i = 0; i < lineCount; i++) {
    if (i > 0) y -= stepBetween(i, match, slots, lineHeight);
    out.push(y);
  }
  return out;
}

const MIN_REAL_LEADING = 0.5;

function stepBetween(
  i: number,
  match: Map<number, number>,
  slots: ParagraphLineSlot[],
  lineHeight: number,
): number {
  const above = match.get(i - 1);
  const here = match.get(i);
  if (above === undefined || here === undefined) return lineHeight;
  if (here !== above + 1) return lineHeight;
  const delta = slots[above]?.baselineY - slots[here]?.baselineY;
  if (!Number.isFinite(delta)) return lineHeight;
  return delta >= MIN_REAL_LEADING * lineHeight ? delta : lineHeight;
}

/**
 * A blank line, inheriting its font from the line it was split off.
 *
 * Without `seed` the slot is stamped base-14 the moment Enter is pressed, and
 * everything typed into it afterwards re-emits against that - so a new line
 * came out in Helvetica while the paragraph around it kept the document's own
 * face. The blank line has no glyphs of its own to judge by, so the only honest
 * default is the font of the line it came from.
 */
export function emptySlot(
  baselineY: number,
  leftX: number,
  run: TextRun,
  fallbackFamily: string,
  seed?: ParagraphLineSlot,
): ParagraphLineSlot {
  return {
    startChar: 0,
    endChar: 0,
    baselineY,
    matrixE: leftX,
    containerPtr: 0,
    fontId: seed ? seed.fontId : fallbackFontIdFor(fallbackFamily),
    fontSize: run.fontSize,
    fontSubset: seed ? seed.fontSubset : false,
    mergedFromPtrs: [],
    mergedFromTexts: [],
    mergedFromBounds: [],
    mergedFromCharStarts: [],
  };
}
