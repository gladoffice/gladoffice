// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
// Modified by GladOffice.
import type { Page } from '@/engine/text/model/Page';
import type { TextRun } from '@/engine/text/model/TextRun';
import type { PageRect } from '@/engine/text/types';
import type { SpacingOf } from '@/engine/text/pdfium/letterSpacing';
import type { DrawnLetter, LettersByObject } from '@/engine/text/pdfium/lineWords';

/** Cluster adjacent text runs on a page into "line groups". */
interface LineGroupInfo {
  /** The merged "virtual" run shown in the overlay. */
  representative: TextRun;
  /** Original runs collapsed into this group, in left-to-right order. */
  members: TextRun[];
}

const BASELINE_TOLERANCE = 0.4;
// Two runs on the same baseline join the same line only when the horizontal gap
// between them is below this absolute cap.
const ABS_MAX_GAP_PT = 12;

const WORD_GAP_MIN_RATIO = 0.2;
const FALLBACK_SPACE_UNIT_RATIO = 0.5;
const MIN_SPACE_UNIT_RATIO = 0.3;
const MAX_SPACE_UNIT_RATIO = 1;
const MULTI_SPACE_UNITS = 1.7;

/** Below this the pen made no space, as Poppler and PDF.js have it too. */
const MIN_PEN_GAP_RATIO = 0.1;
/** The widest single space of a proportional font, with some letter spacing. */
const MAX_ONE_SPACE_RATIO = 0.35;

/**
 * Whether `cur` begins where the pen stood after `prev`: the ink of a 1 or a period ends far before
 * that. The letter spacing of the file is no space either. Only for upright text: PDFium's boxes of
 * slanted letters are wider than the pen's way.
 */
function penGoesOn(
  prev: TextRun,
  cur: TextRun,
  letters: LettersByObject,
  spacingOf: SpacingOf,
): boolean {
  const [before, after] = uprightLetters([prev, cur], letters);
  if (!before || !after) return false;
  const over = penGap(before, after) - MIN_PEN_GAP_RATIO * Math.max(prev.fontSize, 4);
  if (over < 0) return true;
  // reading the spacing is slow, and letters closer together within an object rule it out
  const closer = [before, after].some((own) =>
    own.some(({ x }, i) => i > 0 && x - own[i - 1]!.right <= over),
  );
  return !closer && spacingOf(prev, before) > over;
}

const uprightLetters = (runs: TextRun[], letters: LettersByObject) =>
  runs.map(({ pdfiumObjPtr, matrix: { a, b, c } }) =>
    Math.max(Math.abs(b), Math.abs(c)) < 1e-3 * a ? letters.get(pdfiumObjPtr) : undefined,
  );

const penGap = (before: DrawnLetter[], after: DrawnLetter[]): number =>
  Math.min(...after.map(({ x }) => x)) - Math.max(...before.map(({ right }) => right));

/**
 * Whether the pen moved by no more than one space from the last letter of `prev` to `cur`. It tells
 * a word from a table cell, however far the ink stands apart: a typed space is no object in the
 * file, only this way of the pen. Spaces drawn in a cell do not count towards it.
 */
function oneSpaceBetween(prev: TextRun, cur: TextRun, letters: LettersByObject): boolean {
  const [before, after] = uprightLetters([prev, cur], letters);
  const inked = before?.filter(({ text }) => text.trim());
  if (!inked?.length || !after) return false;
  return penGap(inked, after) <= MAX_ONE_SPACE_RATIO * Math.max(prev.fontSize, 4);
}

/** Whether a rule or the side of a box stands between the two, as between table cells. */
function ruleBetween(prev: TextRun, cur: TextRun, paths: PageRect[]): boolean {
  const base = cur.matrix.f;
  const top = base + 0.5 * Math.max(cur.fontSize, 4);
  return paths.some(
    ({ x, y, width, height }) =>
      y <= base &&
      y + height >= top &&
      [x, x + width].some(
        (side) => side > prev.bounds.x + prev.bounds.width && side < cur.bounds.x,
      ),
  );
}

function junctionGapRatio(
  prev: TextRun,
  cur: TextRun,
  letters: LettersByObject,
  spacingOf: SpacingOf,
): number {
  const fontSize = Math.max(prev.fontSize, 4);
  const ink = (cur.bounds.x - (prev.bounds.x + prev.bounds.width)) / fontSize;
  return ink <= WORD_GAP_MIN_RATIO || penGoesOn(prev, cur, letters, spacingOf) ? 0 : ink;
}

function lineSpaceUnitRatio(
  members: TextRun[],
  letters: LettersByObject,
  spacingOf: SpacingOf,
): number {
  const wordGaps: number[] = [];
  for (let i = 1; i < members.length; i++) {
    const ratio = junctionGapRatio(members[i - 1], members[i], letters, spacingOf);
    if (ratio > WORD_GAP_MIN_RATIO) wordGaps.push(ratio);
  }
  if (wordGaps.length < 2) return FALLBACK_SPACE_UNIT_RATIO;
  wordGaps.sort((a, b) => a - b);
  const lowerMedian = wordGaps[Math.floor((wordGaps.length - 1) / 2)];
  return Math.min(MAX_SPACE_UNIT_RATIO, Math.max(MIN_SPACE_UNIT_RATIO, lowerMedian));
}

function spacesForGap(gapRatio: number, unitRatio: number): number {
  if (gapRatio <= WORD_GAP_MIN_RATIO) return 0;
  const units = gapRatio / unitRatio;
  if (units < MULTI_SPACE_UNITS) return 1;
  return Math.max(2, Math.round(units));
}

// True when a same-baseline cluster's glyphs overlap so heavily that it can't
// be normal running text.
function isDecorativeOverlap(members: TextRun[]): boolean {
  if (members.length < 3) return false;
  let overlapping = 0;
  for (let i = 1; i < members.length; i++) {
    const minAdvance = 0.12 * Math.max(members[i].fontSize, 4);
    if (members[i].bounds.x - members[i - 1].bounds.x < minAdvance) {
      overlapping += 1;
    }
  }
  return overlapping / (members.length - 1) > 0.3;
}

// A run that is just a list bullet (and a narrow glyph).
const BULLET_GLYPHS = /^[\s]*[•·∙▪●○◦‣⁃・‧°]+[\s]*$/;
function isBulletLead(run: TextRun): boolean {
  return BULLET_GLYPHS.test(run.text) && run.bounds.width <= run.fontSize;
}

// Sort one container's runs top-to-bottom / left-to-right and merge
// same-baseline, close-together runs into line groups.
function groupPartitionIntoLines(
  runs: TextRun[],
  out: LineGroupInfo[],
  letters: LettersByObject,
  paths: () => PageRect[],
): void {
  const sorted = [...runs].sort((a, b) => {
    const yDiff = b.matrix.f - a.matrix.f;
    // Same-line band scaled to font size so a list bullet sitting a couple of
    // points above its item still x-sorts onto the item's line.
    const band = BASELINE_TOLERANCE * Math.max(Math.min(a.fontSize, b.fontSize), 4);
    if (Math.abs(yDiff) > Math.max(1, band)) return yDiff;
    return a.bounds.x - b.bounds.x;
  });

  let current: LineGroupInfo | null = null;
  for (const run of sorted) {
    if (!current) {
      current = { representative: run, members: [run] };
      out.push(current);
      continue;
    }
    const ref = current.representative;
    const baseDiff = Math.abs(run.matrix.f - ref.matrix.f);
    const sameLine = baseDiff <= BASELINE_TOLERANCE * Math.max(ref.fontSize, 4);
    const prev = current.members[current.members.length - 1];
    const gap = run.bounds.x - (prev.bounds.x + prev.bounds.width);
    // The gap cap must scale with font size: an inter-word space in a 50pt
    // heading is ~15-25pt, which a flat 12pt cap would treat as a line break.
    const maxGap = Math.max(ABS_MAX_GAP_PT, 0.5 * Math.max(ref.fontSize, 4));
    // A leading bullet is indented from its item by more than an inter-word
    // space; let the item attach across that wider indent.
    const effMaxGap = isBulletLead(prev) ? Math.max(maxGap, 2 * Math.max(ref.fontSize, 4)) : maxGap;
    // Reject joining a run that starts far to the LEFT of the previous run's
    // right edge - a right-column run must never absorb the left column.
    const minNegGap = 0.25 * Math.max(ref.fontSize, 4);
    const close =
      gap >= -minNegGap &&
      (gap <= effMaxGap ||
        (oneSpaceBetween(prev, run, letters) && !ruleBetween(prev, run, paths())));

    if (sameLine && close) {
      current.members.push(run);
    } else {
      current = { representative: run, members: [run] };
      out.push(current);
    }
  }
}

export class LineGrouper {
  /** Group a page's runs and store the result back onto the page. */
  static apply(
    page: Page,
    letters: LettersByObject = new Map(),
    readPaths: () => PageRect[] = () => [],
    spacingOf: SpacingOf = () => 0,
  ): LineGroupInfo[] {
    // read on the first wide gap only: a drawing can have thousands
    let read: PageRect[] | undefined;
    const paths = () => (read ??= readPaths());
    // Partition by form-xobject container BEFORE grouping.
    const partitions = new Map<number, TextRun[]>();
    for (const run of page.runs) {
      const key = run.containerPtr || 0;
      const list = partitions.get(key);
      if (list) list.push(run);
      else partitions.set(key, [run]);
    }

    const groups: LineGroupInfo[] = [];
    for (const partition of partitions.values()) {
      groupPartitionIntoLines(partition, groups, letters, paths);
    }

    // Refine: a "line" whose glyphs heavily OVERLAP in x is not real running
    // text.
    const refined: LineGroupInfo[] = [];
    for (const group of groups) {
      if (group.members.length > 2 && isDecorativeOverlap(group.members)) {
        for (const m of group.members) {
          refined.push({ representative: m, members: [m] });
        }
      } else {
        refined.push(group);
      }
    }
    groups.length = 0;
    groups.push(...refined);

    // Mutate the representative's text/bounds to reflect the merged group and
    // remember the underlying object pointers so ReplaceLineGroupCommand can.
    for (const group of groups) {
      if (group.members.length === 1) {
        // A one-object line still needs its sub-run arrays. EditTextCommand's
        // surgical path requires a non-empty mergedFromPtrs; without it even a
        // two-character append detached the object and re-emitted the whole run
        // from scratch, which is where real documents lost their text.
        const only = group.members[0];
        group.representative.mergedFromPtrs = [only.pdfiumObjPtr];
        group.representative.mergedFromTexts = [only.text];
        group.representative.mergedFromBounds = [
          { x: only.bounds.x, right: only.bounds.x + only.bounds.width },
        ];
        group.representative.mergedFromCharStarts = [0];
        continue;
      }
      // Snapshot per-member texts and bounds BEFORE we mutate the
      // representative.
      const memberTexts = group.members.map((m) => m.text);
      // LibreOffice can end one styled span with a space and start the next
      // with one, the second drawn over the first: one space on the page, two
      // in the text. The next object starts at the previous one's ink edge then,
      // not a space further on. Keep one: the text reads (and edits) as shown,
      // and the pen distance to the next object still carries the space.
      for (let i = 1; i < group.members.length; i++) {
        const prev = group.members[i - 1];
        const cur = group.members[i];
        if (!/\s$/.test(memberTexts[i - 1]) || !/^\s/.test(memberTexts[i])) continue;
        const inkRight = prev.bounds.x + prev.bounds.width;
        if (cur.matrix.e - inkRight < 0.1 * prev.fontSize) {
          memberTexts[i - 1] = memberTexts[i - 1].replace(/\s$/, '');
        }
      }
      const memberBounds = group.members.map((m) => ({
        x: m.bounds.x,
        right: m.bounds.x + m.bounds.width,
      }));
      // When the typesetter emitted a cursor jump instead of a literal space
      // character, the two runs end up with content like ["Hello".
      const parts: string[] = [memberTexts[0]];
      const memberCharStarts: number[] = [0];
      let cumulativeLen = memberTexts[0].length;
      const spaceUnitRatio = lineSpaceUnitRatio(group.members, letters, spacingOf);
      for (let i = 1; i < group.members.length; i++) {
        const prev = group.members[i - 1];
        const cur = group.members[i];
        const prevTail = memberTexts[i - 1].slice(-1);
        const curHead = memberTexts[i].slice(0, 1);
        const extraSpaces = Math.min(
          spacesForGap(junctionGapRatio(prev, cur, letters, spacingOf), spaceUnitRatio),
          oneSpaceBetween(prev, cur, letters) ? 1 : Infinity,
        );
        const prevEndsInSpace = /\s/.test(prevTail);
        const curStartsWithSpace = /\s/.test(curHead);
        const alreadyHave = (prevEndsInSpace ? 1 : 0) + (curStartsWithSpace ? 1 : 0);
        const toInsert = Math.max(0, extraSpaces - alreadyHave);
        if (toInsert > 0) {
          parts.push(' '.repeat(toInsert));
          cumulativeLen += toInsert;
        }
        memberCharStarts.push(cumulativeLen);
        parts.push(memberTexts[i]);
        cumulativeLen += memberTexts[i].length;
      }
      const joined = parts.join('');
      const last = group.members[group.members.length - 1];
      const left = group.representative.bounds.x;
      const right = last.bounds.x + last.bounds.width;
      group.representative.text = joined;
      group.representative.bounds = {
        ...group.representative.bounds,
        x: left,
        width: Math.max(group.representative.bounds.width, right - left),
      };
      // Per-sub-run texts + bounds so EditTextCommand's pure-deletion
      // optimization can map joined-text chars back to their source.
      group.representative.mergedFromTexts = memberTexts;
      group.representative.mergedFromBounds = memberBounds;
      group.representative.mergedFromCharStarts = memberCharStarts;
      group.representative.mergedFromPtrs = group.members.map((m) => m.pdfiumObjPtr);
    }

    // Replace the page's runs with just the representatives.
    page.setRuns(groups.map((g) => g.representative));
    return groups;
  }
}
