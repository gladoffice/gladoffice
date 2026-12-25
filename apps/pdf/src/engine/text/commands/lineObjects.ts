// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
import type { EditorDocument } from '@/engine/text/model/EditorDocument';
import type { Page } from '@/engine/text/model/Page';
import type { ParagraphLineSlot, TextRun } from '@/engine/text/model/TextRun';
import { cloneParagraphLineSlot as cloneSlot } from '@/engine/text/model/TextRun';
import { fallbackFontIdFor } from '@/engine/text/util/fontCapability';
import { onPageAdvanceEm, warmOnPageAdvances } from './editTextHelpers';
import {
  diffSpan,
  measureWhitespaceAdvancePt,
  moveOriginal,
  objBoundsLR,
  objFontPtr,
  objOriginX,
  planLine,
  removeOriginal,
  type ParagraphEditPlan,
} from './partialEdit';
import { splitObject } from './splitObject';

/** A line's objects with the text they draw. */
interface Line {
  slot: ParagraphLineSlot;
  text: string;
}

/**
 * The first half of an edit that changes how many lines `run` has: every object goes to the line it
 * is in from now on, with its font and colour (docs/spec/pdf-reading-ui.md). The plan then turns
 * the text of these lines into `nextLines`, as in an edit within a line. `inserted` are the
 * objects made here; `lettersLost` says that an object a break goes through could not be cut.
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
    const slot = { ...withoutObjects(slots[first]!), baselineY: y };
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
   * is cut in two.
   */
  const breakAt = ({ slot, text }: Line, at: number, x: number, y: number): [Line, Line] => {
    const starts = slot.mergedFromCharStarts;
    const across = starts.findIndex(
      (start, k) => start < at && start + slot.mergedFromTexts[k]!.length > at,
    );
    if (across >= 0) {
      const made = cutSlot(doc, page, slot, across, at);
      if (made) inserted.push(...made);
      else lettersLost = true;
    }
    const head = withoutObjects(slot);
    const tail = { ...withoutObjects(slot), softStart: false, matrixE: x, baselineY: y };
    const after = [...starts.keys()].filter((k) => starts[k]! >= at);
    take(
      head,
      slot,
      [...starts.keys()].filter((k) => starts[k]! < at),
      0,
      0,
    );
    const [first] = after;
    if (first !== undefined)
      take(tail, slot, after, x + spaces(starts[first]! - at, slot) - originOf(slot, first), -at);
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
 * Give object `k` of `slot`, which holds letters of both sides of character `at` of the line, a half
 * for each side. The halves, or null when it cannot be cut exactly.
 */
function cutSlot(
  doc: EditorDocument,
  page: Page,
  slot: ParagraphLineSlot,
  k: number,
  at: number,
): number[] | null {
  const [ptr, text, start] = [
    slot.mergedFromPtrs[k]!,
    slot.mergedFromTexts[k]!,
    slot.mergedFromCharStarts[k]!,
  ];
  const head = text.slice(0, at - start);
  const tail = text.slice(at - start).trimStart();
  // only a space goes over: the object stays with its letters
  if (!tail) return [];
  const tailStart = start + text.length - tail.length;
  if (!head.trim()) {
    slot.mergedFromTexts[k] = tail;
    slot.mergedFromCharStarts[k] = tailStart;
    return [];
  }
  const halves = splitObject(doc, page, ptr, head, tail);
  if (!halves) return null;
  const { x } = slot.mergedFromBounds[k]!;
  slot.mergedFromPtrs.splice(k, 1, ...halves);
  slot.mergedFromTexts.splice(k, 1, head, tail);
  slot.mergedFromBounds.splice(k, 1, ...halves.map((half) => objBoundsLR(doc.module, half, x)));
  slot.mergedFromCharStarts.splice(k, 1, start, tailStart);
  return halves;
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
