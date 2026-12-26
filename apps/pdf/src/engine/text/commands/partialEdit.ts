// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
import type { EditorDocument } from '@/engine/text/model/EditorDocument';
import type { Page } from '@/engine/text/model/Page';
import type { ParagraphLineSlot, TextRun } from '@/engine/text/model/TextRun';
import { cloneParagraphLineSlot as cloneSlot } from '@/engine/text/model/TextRun';
import {
  cssFontSpecFor,
  emitTextLine,
  inkFromRun,
  isVerifiedPerCharPtr,
  measureObjRightEdgePt,
  onPageAdvanceEm,
  warmOnPageAdvances,
  isSubstituteFont,
} from '@/engine/text/commands/editTextHelpers';
import { fallbackFamilyFor, fallbackFontIdFor } from '@/engine/text/util/fontCapability';
import { writeUtf16 } from '@/engine/text/pdfiumShim';
import { transformObject } from '@/engine/text/util/objectTransform';

/** Set the text of an EXISTING PDFium text object, preserving its font. */
export function setObjText(
  m: import('@embedpdf/pdfium').WrappedPdfiumModule,
  ptr: number,
  text: string,
): void {
  if (!ptr) return;
  const buf = writeUtf16(m, text);
  try {
    m.FPDFText_SetText(ptr, buf);
  } catch {
    /* best-effort */
  } finally {
    m.pdfium.wasmExports.free(buf);
  }
}

/**
 * What an edit did to the page's EXISTING objects, so undo can put them back exactly: removed
 * originals (kept alive; their index does not count halves of cut objects), those halves, and
 * translations. Originals are never rewritten in place (PDFium cannot read charcodes back, so a
 * rewrite could not be undone faithfully); changed text is a new object.
 */
export interface EditJournal {
  removed: Array<{ ptr: number; index: number }>;
  halves: Set<number>;
  moved: Array<{ ptr: number; dx: number; dy: number }>;
  /** False when something happened that the journal cannot reverse (objects in a form XObject). */
  complete: boolean;
}

let journal: EditJournal | null = null;

/** Run `fn` while recording page-object removals and moves for an exact undo. */
export function recordEdits<T>(fn: () => T): { result: T; journal: EditJournal } {
  const outer = journal;
  const mine: EditJournal = { removed: [], halves: new Set(), moved: [], complete: true };
  journal = mine;
  try {
    return { result: fn(), journal: mine };
  } finally {
    journal = outer;
  }
}

function pageObjectIndex(
  m: import('@embedpdf/pdfium').WrappedPdfiumModule,
  pagePtr: number,
  ptr: number,
): number {
  const count = m.FPDFPage_CountObjects(pagePtr);
  return Array.from({ length: count }, (_, i) => m.FPDFPage_GetObject(pagePtr, i))
    .filter((object) => object === ptr || !journal?.halves.has(object))
    .indexOf(ptr);
}

/** Remember a half of a cut object, which undo takes off the page. */
export const recordHalf = (ptr: number) => journal?.halves.add(ptr);

/** Remove an original page object, remembering where it was (it stays alive for undo). */
export function removeOriginal(
  m: import('@embedpdf/pdfium').WrappedPdfiumModule,
  pagePtr: number,
  ptr: number,
): void {
  const index = journal ? pageObjectIndex(m, pagePtr, ptr) : -1;
  try {
    if (!m.FPDFPage_RemoveObject(pagePtr, ptr)) return;
  } catch {
    return;
  }
  if (journal) {
    if (index >= 0) journal.removed.push({ ptr, index });
    else journal.complete = false;
  }
}

/** Translate an original object, recording it for undo. */
export function moveOriginal(
  m: import('@embedpdf/pdfium').WrappedPdfiumModule,
  ptr: number,
  dx: number,
  dy = 0,
): void {
  try {
    transformObject(m, ptr, 1, 0, 0, 1, dx, dy);
    journal?.moved.push({ ptr, dx, dy });
  } catch {
    /* best-effort */
  }
}

/** Reverse a journal: drop what the edit added, move and reinsert the originals. */
export function undoJournal(
  m: import('@embedpdf/pdfium').WrappedPdfiumModule,
  pagePtr: number,
  entries: EditJournal,
  inserted: number[],
): void {
  // the edit may have moved or taken out again what it added, which is gone from here on
  const added = new Set([...inserted, ...entries.halves]);
  const takenOut = new Set(entries.removed.map(({ ptr }) => ptr));
  for (const ptr of added) {
    if (!ptr) continue;
    try {
      if (takenOut.has(ptr) || m.FPDFPage_RemoveObject(pagePtr, ptr)) m.FPDFPageObj_Destroy(ptr);
    } catch {
      /* best-effort */
    }
  }
  for (let i = entries.moved.length - 1; i >= 0; i--) {
    const { ptr, dx, dy } = entries.moved[i]!;
    if (added.has(ptr)) continue;
    try {
      transformObject(m, ptr, 1, 0, 0, 1, -dx, -dy);
    } catch {
      /* best-effort */
    }
  }
  for (let i = entries.removed.length - 1; i >= 0; i--) {
    const { ptr, index } = entries.removed[i]!;
    if (added.has(ptr)) continue;
    try {
      m.FPDFPage_InsertObjectAtIndex(
        pagePtr,
        ptr,
        Math.min(index, m.FPDFPage_CountObjects(pagePtr)),
      );
    } catch {
      /* best-effort */
    }
  }
}

/** Read a text object's left/right edge in page points. */
export function objBoundsLR(
  m: import('@embedpdf/pdfium').WrappedPdfiumModule,
  ptr: number,
  fallbackX: number,
): { x: number; right: number } {
  const l = m.pdfium.wasmExports.malloc(4);
  const b = m.pdfium.wasmExports.malloc(4);
  const r = m.pdfium.wasmExports.malloc(4);
  const t = m.pdfium.wasmExports.malloc(4);
  try {
    if (!m.FPDFPageObj_GetBounds(ptr, l, b, r, t)) {
      return { x: fallbackX, right: fallbackX };
    }
    return {
      x: m.pdfium.getValue(l, 'float'),
      right: m.pdfium.getValue(r, 'float'),
    };
  } finally {
    m.pdfium.wasmExports.free(l);
    m.pdfium.wasmExports.free(b);
    m.pdfium.wasmExports.free(r);
    m.pdfium.wasmExports.free(t);
  }
}

// Map freshly-emitted line objects back to the text they carry, building the
// slot's mergedFrom* arrays. `emitted` is emitTextLine's own record of what
// each ptr holds - it emits per word OR per character, so deriving it from the
// text mislabels every ptr past the word count.
function buildSlotMerged(
  m: import('@embedpdf/pdfium').WrappedPdfiumModule,
  ptrs: number[],
  text: string,
  leftX: number,
  emitted?: string[],
): {
  ptrs: number[];
  texts: string[];
  bounds: Array<{ x: number; right: number }>;
  charStarts: number[];
} {
  const outPtrs: number[] = [];
  const texts: string[] = [];
  const bounds: Array<{ x: number; right: number }> = [];
  const charStarts: number[] = [];
  const words: Array<{ text: string; start: number }> = [];
  if (emitted && emitted.length === ptrs.length) {
    let at = 0;
    for (const piece of emitted) {
      const found = text.indexOf(piece, at);
      const start = found >= 0 ? found : at;
      words.push({ text: piece, start });
      at = start + piece.length;
    }
  } else {
    const re = /\S+/g;
    let wm: RegExpExecArray | null;
    while ((wm = re.exec(text)) !== null) {
      words.push({ text: wm[0], start: wm.index });
    }
  }
  for (let i = 0; i < ptrs.length; i++) {
    const w = words[i];
    const b = objBoundsLR(m, ptrs[i], leftX);
    outPtrs.push(ptrs[i]);
    texts.push(w ? w.text : '');
    bounds.push({ x: b.x, right: b.right });
    charStarts.push(w ? w.start : text.length);
  }
  return { ptrs: outPtrs, texts, bounds, charStarts };
}

// Astral characters (emoji, math symbols, CJK ext-B) are two UTF-16 code units.
// The planners index by code UNIT, so a boundary landing between the halves
// would emit a lone surrogate. The helpers below let the planners bail only on
// the edits that actually cut a pair, instead of on any text containing one.
const HI_MIN = 0xd800;
const HI_MAX = 0xdbff;
const LO_MIN = 0xdc00;
const LO_MAX = 0xdfff;

/** Any surrogate code unit at all - BMP-only text skips every check below. */
function hasAnySurrogate(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const u = s.charCodeAt(i);
    if (u >= HI_MIN && u <= LO_MAX) return true;
  }
  return false;
}

/** No orphaned half: every high surrogate is followed by its low. */
function isWellFormedUtf16(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const u = s.charCodeAt(i);
    if (u >= HI_MIN && u <= HI_MAX) {
      const next = i + 1 < s.length ? s.charCodeAt(i + 1) : 0;
      if (next < LO_MIN || next > LO_MAX) return false;
      i++;
      continue;
    }
    if (u >= LO_MIN && u <= LO_MAX) return false;
  }
  return true;
}

/** True when slicing `s` at code-unit `idx` would not cut a surrogate pair. */
function isCodePointBoundary(s: string, idx: number): boolean {
  if (idx <= 0 || idx >= s.length) return true;
  const before = s.charCodeAt(idx - 1);
  const at = s.charCodeAt(idx);
  return !(before >= HI_MIN && before <= HI_MAX && at >= LO_MIN && at <= LO_MAX);
}

/** Push a slice end off the middle of a pair so no half is orphaned. */
function toCodePointBoundary(s: string, idx: number): number {
  return isCodePointBoundary(s, idx) ? idx : idx + 1;
}

// Both halves of every astral char must share the SAME fate in the diff, and a
// kept pair must stay adjacent on the other side. Sibling emoji share a high
// surrogate (U+1F600 and U+1F601 are both \uD83D...), so the code-unit LCS can
// match the highs and drop the lows - exactly the case this rejects.
function surrogatePairsSurviveTogether(
  prev: string,
  next: string,
  keptA: Set<number>,
  keptB: Set<number>,
  alignment: Array<{ aIdx: number; bIdx: number }>,
): boolean {
  const aToB = new Map<number, number>();
  const bToA = new Map<number, number>();
  for (const { aIdx, bIdx } of alignment) {
    aToB.set(aIdx, bIdx);
    bToA.set(bIdx, aIdx);
  }
  for (let a = 0; a + 1 < prev.length; a++) {
    const hi = prev.charCodeAt(a);
    if (hi < HI_MIN || hi > HI_MAX) continue;
    const lo = prev.charCodeAt(a + 1);
    if (lo < LO_MIN || lo > LO_MAX) continue;
    if (keptA.has(a) !== keptA.has(a + 1)) return false;
    if (keptA.has(a) && aToB.get(a + 1) !== (aToB.get(a) ?? -2) + 1) return false;
    a++;
  }
  for (let b = 0; b + 1 < next.length; b++) {
    const hi = next.charCodeAt(b);
    if (hi < HI_MIN || hi > HI_MAX) continue;
    const lo = next.charCodeAt(b + 1);
    if (lo < LO_MIN || lo > LO_MAX) continue;
    if (keptB.has(b) !== keptB.has(b + 1)) return false;
    if (keptB.has(b) && bToA.get(b + 1) !== (bToA.get(b) ?? -2) + 1) return false;
    b++;
  }
  return true;
}

/** Diff-driven partial editing. */
export interface PartialEditOp {
  type: 'keep' | 'insert' | 'modify';
  /** keep / modify: sub-run index in run.mergedFromPtrs */
  subRunIdx?: number;
  /** insert: text to emit in fallback font. modify: surviving chars to
   * SetText onto the existing object (keeps its embedded font). */
  text?: string;
  // insert only: the original sub-run this insert is replacing (came from a
  // "mixed" sub-run whose kept chars need a new emit).
  anchorSubRunIdx?: number;
  /** insert only: the FOLLOWING kept sub-run this insert is a prefix of. */
  anchorBeforeSubRunIdx?: number;
  // insert only: how many whitespace chars in nextText sit between the previous
  // emitted glyph and this insert but belong to NO sub-run.
  leadingGhostCount?: number;
  /** Position in nextText where this op's first char lives. */
  startBIdx: number;
}

export interface PartialEditPlan {
  removePtrs: Array<{ ptr: number; containerPtr: number }>;
  ops: PartialEditOp[];
  /** Per-sub-run status (parallel to prevMergedFromPtrs). */
  subRunStatus: Array<'all-kept' | 'all-deleted' | 'mixed'>;
  /** Snapshot of current model arrays for revert. */
  prevMergedFromPtrs: number[];
  prevMergedFromTexts: string[];
  prevMergedFromBounds: Array<{ x: number; right: number }>;
  /** Char start of each sub-run in the pre-edit line text (to tell adjacent sub-runs apart from ghost gaps). */
  prevMergedFromCharStarts?: number[];
  /** Pre-edit indices of deleted "ghost" whitespace: spaces that are only a gap between objects. */
  deletedGhostChars?: number[];
}

function lcsIndices(
  a: string,
  b: string,
): {
  keptA: Set<number>;
  keptB: Set<number>;
  alignment: Array<{ aIdx: number; bIdx: number }>;
} {
  const m = a.length;
  const n = b.length;
  const dp: Int32Array[] = new Array(m + 1);
  for (let i = 0; i <= m; i++) dp[i] = new Int32Array(n + 1);
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) dp[i][j] = dp[i - 1][j - 1] + 1;
      else dp[i][j] = dp[i - 1][j] >= dp[i][j - 1] ? dp[i - 1][j] : dp[i][j - 1];
    }
  }
  const keptA = new Set<number>();
  const keptB = new Set<number>();
  const alignment: Array<{ aIdx: number; bIdx: number }> = [];
  let i = m;
  let j = n;
  while (i > 0 && j > 0) {
    if (a[i - 1] === b[j - 1]) {
      keptA.add(i - 1);
      keptB.add(j - 1);
      alignment.unshift({ aIdx: i - 1, bIdx: j - 1 });
      i--;
      j--;
    } else if (dp[i - 1][j] >= dp[i][j - 1]) {
      i--;
    } else {
      j--;
    }
  }
  return { keptA, keptB, alignment };
}

export function planPartialEdit(
  run: TextRun,
  prevText: string,
  nextText: string,
  /**
   * Text typed INSIDE an object: rebuild just that object (paragraph lines, whose only
   * alternative is re-emitting the whole line) instead of returning null (single-line
   * runs, whose alternative rewrites the object in place with its own charcodes).
   */
  options: { rebuildInterior?: boolean } = {},
): PartialEditPlan | null {
  if (run.mergedFromPtrs.length === 0) return null;
  if (run.mergedFromTexts.length !== run.mergedFromPtrs.length) return null;
  if (run.mergedFromBounds.length !== run.mergedFromPtrs.length) return null;
  if (nextText.length === 0) return null;
  if (prevText === nextText) return null;
  // Astral text is diffed in code UNITS. Rather than refusing every run that
  // holds a pair, refuse only the edits that would cut one (checked below).
  const astral = hasAnySurrogate(prevText) || hasAnySurrogate(nextText);
  if (astral && (!isWellFormedUtf16(prevText) || !isWellFormedUtf16(nextText))) {
    return null;
  }

  let { keptA, keptB, alignment } = lcsIndices(prevText, nextText);

  // Pure append (nextText starts with prevText): force the trivial 1:1 prefix
  // alignment.
  if (nextText.startsWith(prevText)) {
    keptA = new Set();
    keptB = new Set();
    alignment = [];
    for (let i = 0; i < prevText.length; i++) {
      keptA.add(i);
      keptB.add(i);
      alignment.push({ aIdx: i, bIdx: i });
    }
  }

  // Only now, against the alignment the ops walk will actually use: a diff
  // boundary landing inside an astral char would emit a lone surrogate.
  if (astral && !surrogatePairsSurviveTogether(prevText, nextText, keptA, keptB, alignment)) {
    return null;
  }

  // Read per-sub-run char-start positions directly off the run.
  if (
    run.mergedFromCharStarts.length !== run.mergedFromPtrs.length ||
    run.mergedFromCharStarts.some((s) => s < 0 || s > prevText.length)
  ) {
    // Stale or missing char-starts (e.g. an overlay-path edit cleared
    // the ptrs without also setting char-starts). Bail safely.
    return null;
  }
  const charToSubRun = new Array<number>(prevText.length).fill(-1);
  const subRunRanges: Array<{ start: number; end: number } | null> = [];
  for (let i = 0; i < run.mergedFromTexts.length; i++) {
    const subText = run.mergedFromTexts[i];
    const start = run.mergedFromCharStarts[i];
    const end = start + subText.length;
    if (subText.length === 0) {
      subRunRanges.push({ start, end });
      continue;
    }
    if (end > prevText.length) return null;
    // Sanity check: the stored chars must actually match prevText at
    // that position. Catches model corruption without silent drift.
    if (prevText.slice(start, end) !== subText) return null;
    // A sub-run split mid-pair would make "modify" SetText half a char.
    if (astral && (!isCodePointBoundary(prevText, start) || !isCodePointBoundary(prevText, end))) {
      return null;
    }
    for (let c = start; c < end; c++) {
      charToSubRun[c] = i;
    }
    subRunRanges.push({ start, end });
  }

  // Keep each sub-run's surviving chars contiguous. The LCS may match a sub-run's
  // trailing space to an IDENTICAL space the user typed further on ("propose" + " "
  // typed after it: the object "e " then matches 'e' at 6 and ' ' at 8). The two
  // alignments spell the same text, but only the adjacent one fits the object on the
  // page, so slide such a match back next to its neighbour (the typed char becomes the
  // insert instead). Without this, the interior-insert guard below rejects the plan
  // and the whole line is re-emitted, shifting words the user never touched.
  {
    const aToB = new Map<number, number>();
    for (const { aIdx, bIdx } of alignment) aToB.set(aIdx, bIdx);
    let moved = false;
    for (let a = 0; a + 1 < prevText.length; a++) {
      const sr = charToSubRun[a];
      if (sr < 0 || charToSubRun[a + 1] !== sr) continue;
      const b = aToB.get(a);
      const bNext = aToB.get(a + 1);
      if (b === undefined || bNext === undefined || bNext === b + 1) continue;
      const target = b + 1;
      if (keptB.has(target) || nextText[target] !== prevText[a + 1]) continue;
      keptB.delete(bNext);
      keptB.add(target);
      aToB.set(a + 1, target);
      moved = true;
    }
    if (moved) {
      alignment = [...aToB].map(([aIdx, bIdx]) => ({ aIdx, bIdx })).sort((x, y) => x.aIdx - y.aIdx);
    }
  }

  // Classify sub-runs by counting how many of their own chars (the
  // tracked range, not ghost gaps) survived the LCS.
  const subRunStatus: Array<'all-kept' | 'all-deleted' | 'mixed'> = [];
  const mixedSubRuns = new Set<number>();
  // For each mixed sub-run, the surviving chars (in original order).
  const mixedSurviving = new Map<number, string>();
  for (let i = 0; i < run.mergedFromTexts.length; i++) {
    const range = subRunRanges[i];
    if (!range) {
      subRunStatus.push('all-kept');
      continue;
    }
    const subLen = range.end - range.start;
    if (subLen === 0) {
      subRunStatus.push('all-kept');
      continue;
    }
    let keptCount = 0;
    for (let c = range.start; c < range.end; c++) {
      if (keptA.has(c)) {
        keptCount += 1;
      }
    }
    if (keptCount === 0) subRunStatus.push('all-deleted');
    else if (keptCount === subLen) subRunStatus.push('all-kept');
    else {
      // Partly deleted: rebuild it. Its surviving chars flow into the insert that
      // replaces it (same font, anchored at its origin). Rewriting the original in
      // place could not be undone faithfully, since PDFium cannot read charcodes back.
      subRunStatus.push('all-deleted');
    }
  }

  // Build ops by walking nextText.
  const ops: PartialEditOp[] = [];
  let lastSubRun = -1;
  let insertBuf = '';
  let insertAnchorSubRun: number | undefined;
  let insertStartBIdx = 0;
  // bIdx of the last char that produced (or rode on) a glyph - i.e. a kept real
  // char, a modified char, or an inserted char.
  let lastEmittedBIdx = -1;
  // Ghost whitespace chars sitting right before the pending insert.
  let insertLeadingGhosts = 0;
  // Mixed sub-runs we've already emitted a single "modify" op for, so a
  // later surviving char from the same sub-run doesn't emit a second.
  const modifiedSubRuns = new Set<number>();
  function flushInsert(anchorBeforeSubRunIdx?: number): void {
    if (insertBuf.length === 0) return;
    ops.push({
      type: 'insert',
      text: insertBuf,
      anchorSubRunIdx: insertAnchorSubRun,
      anchorBeforeSubRunIdx,
      leadingGhostCount: insertLeadingGhosts,
      startBIdx: insertStartBIdx,
    });
    insertBuf = '';
    insertAnchorSubRun = undefined;
    insertLeadingGhosts = 0;
  }
  // Map next-bIdx → aIdx via alignment array
  const bToA = new Map<number, number>();
  for (const { aIdx, bIdx } of alignment) bToA.set(bIdx, aIdx);
  // prevText index of the last kept char walked so far.
  let lastKeptA = -1;
  /**
   * An insert that begins exactly where a deleted sub-run began REPLACES it:
   * anchor it at that sub-run's x, so it lands where the old glyphs were
   * (after any space the previous word carries) instead of at the previous
   * word's ink edge.
   */
  function replacedSubRunAt(fromA: number): number | undefined {
    let a = fromA;
    while (a < prevText.length && charToSubRun[a] === -1 && /\s/.test(prevText[a])) a++;
    const sr = a < prevText.length ? charToSubRun[a] : -1;
    if (sr < 0 || subRunStatus[sr] !== 'all-deleted') return undefined;
    return subRunRanges[sr]?.start === a ? sr : undefined;
  }
  function startInsert(b: number): void {
    insertStartBIdx = b;
    // Whitespace chars skipped since the last real glyph are ghost
    // spaces this insert must sit AFTER (not on top of).
    insertLeadingGhosts = Math.max(0, b - lastEmittedBIdx - 1);
    insertAnchorSubRun = replacedSubRunAt(lastKeptA + 1);
  }

  // INTERIOR INSERTS. Text typed INSIDE a sub-run ("i" between "y" and the space the
  // object "y " carries) cannot be expressed as keep + insert around that object.
  // With `rebuildInterior`, rebuild just that object: mark it deleted so its surviving
  // chars join the insert (anchored at its x). In a paragraph the alternative is
  // re-emitting the whole line, which moved every untouched word on it.
  {
    const keptMin = new Map<number, number>();
    const keptMax = new Map<number, number>();
    const keptCnt = new Map<number, number>();
    for (const b of keptB) {
      const a = bToA.get(b);
      if (a === undefined) continue;
      const sr = charToSubRun[a];
      if (sr < 0) continue;
      keptMin.set(sr, Math.min(keptMin.get(sr) ?? b, b));
      keptMax.set(sr, Math.max(keptMax.get(sr) ?? b, b));
      keptCnt.set(sr, (keptCnt.get(sr) ?? 0) + 1);
    }
    for (const [sr, cnt] of keptCnt) {
      if (keptMax.get(sr)! - keptMin.get(sr)! + 1 === cnt) continue;
      if (!options.rebuildInterior) return null;
      subRunStatus[sr] = 'all-deleted';
      mixedSubRuns.delete(sr);
      mixedSurviving.delete(sr);
    }
  }

  for (let b = 0; b < nextText.length; b++) {
    if (keptB.has(b)) {
      const a = bToA.get(b)!;
      const subRunIdx = charToSubRun[a];
      // A surviving space of a deleted sub-run is re-emitted by the insert,
      // so it does not move the "last kept" position the anchor looks from.
      if (subRunIdx === -1 || subRunStatus[subRunIdx] !== 'all-deleted') lastKeptA = a;
      // Ghost char (LineGrouper-synthesised whitespace, not part of any PDFium
      // text object).
      if (subRunIdx === -1) continue;
      // Whitespace-only survivor of a now-deleted sub-run: never keep its ptr,
      // but keep the space itself. PDFs often carry a word's trailing space in
      // the same object as its last glyph ("0 " of "30 days"); dropping it with
      // the object subtracted the space's advance too, so replacing "30" with
      // "14" produced "14days". Re-created as insert text, the space becomes a
      // positional gap of the right width (inserts emit words, not spaces).
      if (subRunStatus[subRunIdx] === 'all-deleted') {
        if (insertBuf.length === 0) startInsert(b);
        insertBuf += nextText[b];
        lastEmittedBIdx = b;
        continue;
      }
      // Surviving chars of a mixed sub-run keep their ORIGINAL embedded font:
      // we SetText the surviving substring back onto the existing.
      if (mixedSubRuns.has(subRunIdx)) {
        flushInsert();
        if (!modifiedSubRuns.has(subRunIdx)) {
          ops.push({
            type: 'modify',
            subRunIdx,
            text: mixedSurviving.get(subRunIdx) ?? '',
            startBIdx: b,
          });
          modifiedSubRuns.add(subRunIdx);
        }
        lastEmittedBIdx = b;
        continue;
      }
      // A pending pure-insert that ends in a non-whitespace char, sits at the
      // START of this NEW sub-run.
      let anchorBeforeIdx: number | undefined;
      if (
        insertBuf.length > 0 &&
        insertAnchorSubRun === undefined &&
        subRunIdx !== lastSubRun &&
        !/\s$/.test(insertBuf) &&
        (insertStartBIdx === 0 || /\s/.test(nextText[insertStartBIdx - 1])) &&
        // ...and only when nothing (not even a ghost space) sits between the two:
        // "c" typed into "propose␣␣a" between the spaces must not glue onto "a".
        b === insertStartBIdx + insertBuf.length
      ) {
        anchorBeforeIdx = subRunIdx;
      }
      flushInsert(anchorBeforeIdx);
      if (subRunIdx !== lastSubRun) {
        ops.push({ type: 'keep', subRunIdx, startBIdx: b });
        lastSubRun = subRunIdx;
      }
      lastEmittedBIdx = b;
    } else {
      if (insertBuf.length === 0) startInsert(b);
      insertBuf += nextText[b];
      lastEmittedBIdx = b;
    }
  }
  flushInsert();

  // Collect removals: only ALL-deleted sub-runs.
  const removePtrs: Array<{ ptr: number; containerPtr: number }> = [];
  for (let i = 0; i < run.mergedFromPtrs.length; i++) {
    if (subRunStatus[i] === 'all-deleted') {
      removePtrs.push({
        ptr: run.mergedFromPtrs[i],
        containerPtr: run.containerPtr,
      });
    }
  }

  if (ops.length === 0) return null;

  return {
    removePtrs,
    ops,
    subRunStatus,
    prevMergedFromPtrs: [...run.mergedFromPtrs],
    prevMergedFromTexts: [...run.mergedFromTexts],
    prevMergedFromBounds: run.mergedFromBounds.map((b) => ({ ...b })),
    prevMergedFromCharStarts: [...run.mergedFromCharStarts],
    deletedGhostChars: [...prevText].flatMap((ch, a) =>
      charToSubRun[a] === -1 && !keptA.has(a) && /\s/.test(ch) ? [a] : [],
    ),
  };
}

let _wsMeasureCanvas: HTMLCanvasElement | null = null;
/** Canvas-measured advance width for whitespace chars. */
export function measureWhitespaceAdvancePt(
  text: string,
  fontFamily: string,
  fontSizePt: number,
): number {
  if (typeof document === 'undefined') return text.length * fontSizePt * 0.27;
  if (!_wsMeasureCanvas) _wsMeasureCanvas = document.createElement('canvas');
  const ctx = _wsMeasureCanvas.getContext('2d');
  if (!ctx) return text.length * fontSizePt * 0.27;
  // px on purpose: an n-px font measured in px returns the same number as
  // an n-pt font in pt; `${n}pt` would inflate the result by 4/3.
  ctx.font = cssFontSpecFor(fontFamily, fontSizePt);
  return ctx.measureText(text).width;
}

interface FontReadingModule {
  FPDFTextObj_GetFont?: (ptr: number) => number;
}

// Borrow the font handle from the FIRST surviving sub-object that wasn't slated
// for removal.
function borrowFontFromSurvivor(
  m: import('@embedpdf/pdfium').WrappedPdfiumModule,
  plan: PartialEditPlan,
): number {
  const fontMod = m as unknown as FontReadingModule;
  if (!fontMod.FPDFTextObj_GetFont) return 0;
  const removed = new Set(plan.removePtrs.map((r) => r.ptr));
  for (let i = 0; i < plan.prevMergedFromPtrs.length; i++) {
    const ptr = plan.prevMergedFromPtrs[i];
    if (!ptr || removed.has(ptr)) continue;
    try {
      const fontPtr = fontMod.FPDFTextObj_GetFont(ptr);
      if (fontPtr) return fontPtr;
    } catch {
      /* try next survivor */
    }
  }
  return 0;
}

// Borrow the font of a surviving sub-object that ACTUALLY CONTAINS the
// characters we're about to insert.
function borrowFontForChars(
  m: import('@embedpdf/pdfium').WrappedPdfiumModule,
  plan: PartialEditPlan,
  chars: string,
): number {
  const fontMod = m as unknown as FontReadingModule;
  if (!fontMod.FPDFTextObj_GetFont) return 0;
  const removed = new Set(plan.removePtrs.map((r) => r.ptr));
  const want = new Set([...chars].filter((c) => c.trim().length > 0));
  if (want.size > 0) {
    // Prefer a survivor whose text shares the most chars with the insert
    // (so multi-char inserts pick a font covering as much as possible).
    let bestPtr = 0;
    let bestScore = 0;
    for (let i = 0; i < plan.prevMergedFromPtrs.length; i++) {
      const ptr = plan.prevMergedFromPtrs[i];
      if (!ptr || removed.has(ptr)) continue;
      const text = plan.prevMergedFromTexts[i] ?? '';
      let score = 0;
      for (const c of text) if (want.has(c)) score += 1;
      if (score > bestScore) {
        bestScore = score;
        bestPtr = ptr;
      }
    }
    if (bestPtr) {
      try {
        const fontPtr = fontMod.FPDFTextObj_GetFont(bestPtr);
        if (fontPtr) return fontPtr;
      } catch {
        /* fall through */
      }
    }
  }
  return borrowFontFromSurvivor(m, plan);
}

interface FormRemovalModule {
  FPDFFormObj_RemoveObject?: (form: number, obj: number) => boolean;
}

interface PartialEditApplyResult {
  newMergedFromPtrs: number[];
  newMergedFromTexts: string[];
  newMergedFromBounds: Array<{ x: number; right: number }>;
  /** Per-sub-run char-start positions in the NEW run.text (post-edit). */
  newMergedFromCharStarts: number[];
  insertedPtrs: number[];
  newBoundsX: number;
  newBoundsWidth: number;
}

export function applyPartialEditPlan(
  doc: EditorDocument,
  page: Page,
  run: TextRun,
  plan: PartialEditPlan,
  /** Override the baseline used for emitted inserts. */
  baselineY?: number,
  // Override the left edge used for the FIRST unanchored insert (before any
  // keep op has set the cursor).
  defaultX?: number,
): PartialEditApplyResult {
  const m = doc.module;
  const formMod = m as unknown as FormRemovalModule;
  const emitY = baselineY ?? run.matrix.f;
  const startX = defaultX ?? run.bounds.x;
  // Glyph advances are measured off the page: take them before the removals
  // below take away the only object that shows a glyph (a one-object line).
  warmOnPageAdvances(m, page.pagePtr);
  // Removals run before the walk below: it re-emits from the surviving
  // pointers, so a deleted object still on the page would be re-counted.
  // A run inside a form XObject owns page-level objects too once an edit has
  // re-emitted part of it: remove each object from where it actually lives.
  // Asking the form to remove a page object failed silently and left the old
  // text on the page under the new one.
  const onPage = new Set<number>();
  for (let i = 0, n = m.FPDFPage_CountObjects(page.pagePtr); i < n; i++)
    onPage.add(m.FPDFPage_GetObject(page.pagePtr, i));
  for (const { ptr, containerPtr } of plan.removePtrs) {
    if (!ptr) continue;
    if (containerPtr && !onPage.has(ptr) && formMod.FPDFFormObj_RemoveObject) {
      try {
        formMod.FPDFFormObj_RemoveObject(containerPtr, ptr);
      } catch {
        /* best-effort */
      }
      if (journal) journal.complete = false;
    } else {
      removeOriginal(m, page.pagePtr, ptr);
    }
  }

  const fallbackFamily = fallbackFamilyFor(run.fontId);
  const newMergedFromPtrs: number[] = [];
  const newMergedFromTexts: string[] = [];
  const newMergedFromBounds: Array<{ x: number; right: number }> = [];
  const newMergedFromCharStarts: number[] = [];
  const insertedPtrs: number[] = [];

  // Font-borrow strategy for inserted text: Embedded CID fonts have no reliable
  // Unicode→CID reverse lookup (ToUnicode CMaps are one-way by design).
  const survivingChars = new Set<string>();
  for (let i = 0; i < plan.prevMergedFromTexts.length; i++) {
    if (plan.subRunStatus[i] !== 'all-deleted') {
      for (const ch of plan.prevMergedFromTexts[i]) survivingChars.add(ch);
    }
  }
  for (const otherPage of doc.loadedPages()) {
    for (const otherRun of otherPage.runs) {
      if (otherRun.fontId !== run.fontId) continue;
      for (const ch of otherRun.text) survivingChars.add(ch);
      for (const sub of otherRun.mergedFromTexts) {
        for (const ch of sub) survivingChars.add(ch);
      }
    }
  }
  let allInsertCharsAreSafe = true;
  for (const op of plan.ops) {
    if (op.type === 'insert' && op.text) {
      for (const ch of op.text) {
        if (!survivingChars.has(ch)) {
          allInsertCharsAreSafe = false;
          break;
        }
      }
    }
    if (!allInsertCharsAreSafe) break;
  }

  // Strategy: walk ops in order.
  let firstX = startX;
  let lastEnd = startX;
  let offset = 0;
  // Tracks the highest sub-run index we've already accounted for in `offset`.
  let processedUpTo = -1;
  // Pen positions, not ink edges: the pen after a sub-run is where the next glyph
  // starts, which includes a trailing space carried by the same object ("e " in
  // Chromium output). Ink edges dropped those spaces ("14days", "fullidentity").
  // Advances come from the document's own font where possible: the same glyphs
  // measured elsewhere on the page (onPageAdvanceEm). Ink widths miss both side
  // bearings, which added up to a visible gap after a few Backspaces.
  const emOf = (font: number, ch: string) =>
    font ? onPageAdvanceEm(m, page.pagePtr, font, ch) : null;
  const runFont = plan.prevMergedFromPtrs.map((p) => objFontPtr(m, p)).find((f) => f !== 0) ?? 0;
  const spaceEm = emOf(runFont, ' ');
  const spaceAdv =
    (spaceEm != null
      ? spaceEm * run.fontSize
      : measureWhitespaceAdvancePt(' ', fallbackFamily, run.fontSize)) + run.charSpacingPt;
  const trailingWs = (text: string) => text.length - text.replace(/\s+$/, '').length;
  const starts = plan.prevMergedFromCharStarts;
  // Pen positions are TEXT ORIGINS. Object bounds are ink boxes, one side bearing
  // right of the origin; deriving pens from them drifted by that bearing on every
  // keystroke. Objects inside a form XObject have form-relative matrices: ink then.
  const origins = plan.prevMergedFromPtrs.map(
    (ptr, i) =>
      (run.containerPtr && !onPage.has(ptr) ? null : objOriginX(m, ptr)) ??
      plan.prevMergedFromBounds[i]?.x ??
      0,
  );
  /**
   * Advance of sub-run i: exact when the next sub-run starts right after it; else the
   * sum of its glyphs' on-page advances; else ink width plus trailing spaces.
   */
  function advanceOf(i: number): number {
    const b = plan.prevMergedFromBounds[i];
    if (!b) return 0;
    const text = plan.prevMergedFromTexts[i] ?? '';
    const next = plan.prevMergedFromBounds[i + 1];
    if (
      starts &&
      next &&
      starts[i + 1] === starts[i]! + text.length &&
      origins[i + 1]! > origins[i]!
    )
      return origins[i + 1]! - origins[i]!;
    const ink = b.right - Math.min(b.x, origins[i]!) + trailingWs(text) * spaceAdv;
    const advance = textAdvance(text, objFontPtr(m, plan.prevMergedFromPtrs[i] ?? 0)) ?? ink;
    // ink where justified or of another size; but a full-width comma inks only a corner of its square
    const blank = /[\u3001-\u303f\uff01-\uff60]$/.test(text) ? 1 : 1 / 4;
    return ink - advance > run.fontSize / 4 || advance - ink > run.fontSize * blank ? ink : advance;
  }
  /** Pen advance of `text` in `font` from on-page glyph advances (null if a glyph is unknown). */
  function textAdvance(text: string, font: number): number | null {
    let sum = 0;
    for (const ch of text) {
      if (/\s/.test(ch)) {
        sum += spaceAdv;
        continue;
      }
      // Not on the page yet (a letter typed in a stand-in font): the font's
      // own glyph width. The ink box is no advance: an "I" is one thin stem.
      const em = emOf(font, ch) ?? glyphWidthEm(font, ch);
      if (em == null) return null;
      sum += em * run.fontSize + run.charSpacingPt;
    }
    return sum;
  }
  function glyphWidthEm(font: number, ch: string): number | null {
    if (!font) return null;
    const buf = m.pdfium.wasmExports.malloc(4);
    try {
      if (!m.FPDFFont_GetGlyphWidth(font, ch.codePointAt(0)!, 1, buf)) return null;
      const w = m.pdfium.getValue(buf, 'float');
      return w > 0 ? w : null;
    } finally {
      m.pdfium.wasmExports.free(buf);
    }
  }
  // Deleted ghost spaces are gaps with no object; closing them moves what follows.
  const ghostDeletes = [...(plan.deletedGhostChars ?? [])];
  function absorbGhostsBefore(prevIdx: number): void {
    while (ghostDeletes.length && ghostDeletes[0]! < prevIdx) {
      ghostDeletes.shift();
      offset -= spaceAdv;
    }
  }
  function absorbDeletesBefore(idx: number): void {
    for (let i = processedUpTo + 1; i < idx; i++) {
      if (plan.subRunStatus[i] === 'all-deleted') offset -= advanceOf(i);
    }
    if (starts && idx < starts.length) absorbGhostsBefore(starts[idx]!);
    processedUpTo = Math.max(processedUpTo, idx);
  }

  for (const op of plan.ops) {
    if (op.type === 'keep' && op.subRunIdx !== undefined) {
      absorbDeletesBefore(op.subRunIdx);
      const ptr = plan.prevMergedFromPtrs[op.subRunIdx];
      const text = plan.prevMergedFromTexts[op.subRunIdx];
      const origBounds = plan.prevMergedFromBounds[op.subRunIdx];
      if (Math.abs(offset) > 0.05) moveOriginal(m, ptr, offset);
      const newX = origBounds.x + offset;
      const newRight = origBounds.right + offset;
      newMergedFromPtrs.push(ptr);
      newMergedFromTexts.push(text);
      newMergedFromBounds.push({ x: newX, right: newRight });
      newMergedFromCharStarts.push(op.startBIdx);
      lastEnd = origins[op.subRunIdx]! + offset + advanceOf(op.subRunIdx);
    } else if (op.type === 'modify' && op.subRunIdx !== undefined && op.text !== undefined) {
      // Edit a mixed sub-run's EXISTING object in place: SetText the surviving
      // chars so the embedded font is kept.
      absorbDeletesBefore(op.subRunIdx);
      const ptr = plan.prevMergedFromPtrs[op.subRunIdx];
      const origBounds = plan.prevMergedFromBounds[op.subRunIdx];
      const origWidth = origBounds.right - origBounds.x;
      const modText = op.text;
      // Read the object's own font BEFORE we touch it, so a fallback re-emit
      // can reuse the same embedded font via the charcode/backend path.
      const modFontPtr = objFontPtr(m, ptr);
      setObjText(m, ptr, modText);
      if (Math.abs(offset) > 0.05) {
        try {
          transformObject(m, ptr, 1, 0, 0, 1, offset, 0);
        } catch {
          /* best-effort */
        }
      }
      const newX = origBounds.x + offset;
      const measuredRight = measureObjRightEdgePt(m, ptr);
      // Validate the in-place SetText the SAME way inserts are validated.
      const modNonWs = modText.replace(/\s+/g, '').length;
      const modMinExpected = modNonWs * run.fontSize * 0.15;
      if (modNonWs > 0 && measuredRight - newX < modMinExpected) {
        try {
          m.FPDFPage_RemoveObject(page.pagePtr, ptr);
        } catch {
          /* best-effort */
        }
        const reptrs = emitTextLine({
          doc,
          page,
          text: modText,
          x: newX,
          y: emitY,
          fontSize: run.fontSize,
          fill: run.fill,
          ...inkFromRun(run),
          originalFontPtr: modFontPtr,
          originalFontSubset: run.fontSubset,
          charSpacingPt: run.charSpacingPt,
          fallbackFamily,
        });
        let reRight = newX;
        for (const rp of reptrs) {
          const r = measureObjRightEdgePt(m, rp);
          if (r > reRight) reRight = r;
        }
        if (reptrs.length === 0) {
          // Nothing representable emitted - treat like a deletion: the sub-run's
          // width collapses and following sub-runs shift left to close the gap.
          offset -= advanceOf(op.subRunIdx);
        } else {
          // Slice modText across the re-emitted ptrs so each stored text is
          // contiguous and the next edit's char-range sanity check still tiles.
          const total = reRight - newX;
          const per = Math.max(1, Math.floor(modText.length / reptrs.length));
          let cur = newX;
          let charCursor = 0;
          for (let i = 0; i < reptrs.length; i++) {
            const isLast = i === reptrs.length - 1;
            const slice = isLast
              ? modText.slice(charCursor)
              : modText.slice(charCursor, toCodePointBoundary(modText, charCursor + per));
            const w = total / reptrs.length;
            newMergedFromPtrs.push(reptrs[i]);
            newMergedFromTexts.push(slice);
            newMergedFromBounds.push({ x: cur, right: cur + w });
            newMergedFromCharStarts.push(op.startBIdx + charCursor);
            insertedPtrs.push(reptrs[i]);
            cur += w;
            charCursor += slice.length;
          }
          const reAdvance = reRight - newX + trailingWs(modText) * spaceAdv;
          lastEnd = origins[op.subRunIdx]! + offset + reAdvance;
          offset += reAdvance - advanceOf(op.subRunIdx);
        }
      } else {
        const newRight = measuredRight > newX ? measuredRight : newX + origWidth;
        newMergedFromPtrs.push(ptr);
        newMergedFromTexts.push(modText);
        newMergedFromBounds.push({ x: newX, right: newRight });
        newMergedFromCharStarts.push(op.startBIdx);
        // Subsequent sub-runs shift by the ADVANCE delta: removing "a "'s space
        // (joining two words) must close the gap, which the ink width never saw.
        const newAdvance =
          textAdvance(modText, modFontPtr) ?? newRight - newX + trailingWs(modText) * spaceAdv;
        lastEnd = origins[op.subRunIdx]! + offset + newAdvance;
        offset += newAdvance - advanceOf(op.subRunIdx);
      }
    } else if (op.type === 'insert' && op.text) {
      const insertText = op.text;
      const anchorIdx = op.anchorSubRunIdx;
      const beforeIdx = op.anchorBeforeSubRunIdx;
      if (anchorIdx !== undefined) absorbDeletesBefore(anchorIdx);
      else if (beforeIdx !== undefined) absorbDeletesBefore(beforeIdx);
      const origBounds = anchorIdx !== undefined ? plan.prevMergedFromBounds[anchorIdx] : null;
      // "prefix of the following word" anchor: emit at that kept sub-run's
      // original left edge so the insert + the glyphs after it read as one.
      const beforeBounds = beforeIdx !== undefined ? plan.prevMergedFromBounds[beforeIdx] : null;
      // Anchor priority: * anchorSubRunIdx: emit at the replaced sub-run's x.
      const leadingGap = (op.leadingGhostCount ?? 0) * spaceAdv;
      const anchorX = origBounds
        ? origins[anchorIdx!]! + offset
        : beforeBounds
          ? origins[beforeIdx!]! + offset
          : lastEnd + leadingGap;

      // Borrow the font from a survivor that actually contains the inserted
      // chars, so the new glyph reuses that exact embedded font.
      // Characters not seen on the loaded pages (a capital used only on page 2)
      // may still be in the subset: try the line's own font; emitTextLine checks
      // the rendered width and read-back and falls back to base-14 if it is not.
      // The text keeps the style it is typed into: the font of the object it
      // rebuilds, else of the word it prefixes, else of the text before it. A
      // bold word stays bold in a line that mixes bold, italic and regular.
      // Letters that font lacks are substituted one by one by emitTextLine.
      // A stand-in font (a letter the document font lacked, typed earlier) is
      // no style to keep: it would carry every later letter, and cannot draw
      // most of them (U+6587 after a substituted "B" was dropped).
      const styleFontPtr = (() => {
        const n = plan.prevMergedFromPtrs.length;
        const order: number[] = [];
        if (anchorIdx !== undefined) order.push(anchorIdx);
        if (beforeIdx !== undefined) order.push(beforeIdx);
        for (let i = Math.min(processedUpTo, n - 1); i >= 0; i--) order.push(i);
        for (let i = Math.max(processedUpTo + 1, 0); i < n; i++) order.push(i);
        for (const i of order) {
          const font = objFontPtr(m, plan.prevMergedFromPtrs[i] ?? 0);
          if (font && !isSubstituteFont(font)) return font;
        }
        return 0;
      })();
      const borrowedFontPtr =
        styleFontPtr ||
        (allInsertCharsAreSafe
          ? borrowFontForChars(m, plan, insertText)
          : borrowFontFromSurvivor(m, plan));

      // Try the borrowed source font first; measure the result and fall back to
      // Helvetica if the rendered width is sub-threshold.
      // What each emitted object carries: emitTextLine writes a word, a piece
      // of one or a single letter per object depending on the font.
      let emittedTexts: string[] = [];
      let ptrs = emitTextLine({
        doc,
        page,
        text: insertText,
        x: anchorX,
        y: emitY,
        fontSize: run.fontSize,
        fill: run.fill,
        ...inkFromRun(run),
        outTexts: emittedTexts,
        spaceAdvancePt: spaceAdv - run.charSpacingPt,
        originalFontPtr: borrowedFontPtr,
        originalFontSubset: run.fontSubset,
        charSpacingPt: run.charSpacingPt,
        fallbackFamily,
      });
      let realRightEdge = anchorX;
      for (const ptr of ptrs) {
        const r = measureObjRightEdgePt(m, ptr);
        if (r > realRightEdge) realRightEdge = r;
      }
      let measuredWidth = realRightEdge - anchorX;

      // Heuristic: a working visible glyph is at least ~0.15 * fontSize wide.
      const nonWhitespaceLen = insertText.replace(/\s/g, '').length;
      const minExpected = nonWhitespaceLen * run.fontSize * 0.15;
      // Skip the tofu retry when ALL returned ptrs came from the per-char
      // backend emit branch in emitTextLine.
      const allVerified = ptrs.length > 0 && ptrs.every((p) => isVerifiedPerCharPtr(p));
      if (
        !allVerified &&
        borrowedFontPtr !== 0 &&
        nonWhitespaceLen > 0 &&
        measuredWidth < minExpected
      ) {
        // Remove the failed text objects before retrying.
        for (const ptr of ptrs) {
          if (!ptr) continue;
          try {
            m.FPDFPage_RemoveObject(page.pagePtr, ptr);
          } catch {
            /* best-effort */
          }
        }
        emittedTexts = [];
        ptrs = emitTextLine({
          doc,
          page,
          text: insertText,
          x: anchorX,
          y: emitY,
          fontSize: run.fontSize,
          fill: run.fill,
          ...inkFromRun(run),
          outTexts: emittedTexts,
          spaceAdvancePt: spaceAdv - run.charSpacingPt,
          originalFontPtr: 0,
          charSpacingPt: run.charSpacingPt,
          fallbackFamily,
        });
        realRightEdge = anchorX;
        for (const ptr of ptrs) {
          const r = measureObjRightEdgePt(m, ptr);
          if (r > realRightEdge) realRightEdge = r;
        }
        measuredWidth = realRightEdge - anchorX;
      }
      // Add TRAILING spaces: emitTextLine already placed the leading and inner
      // ones, so the measured edge covers them; counting all of them again pushed
      // the following text one space too far per space typed.
      // Push what follows by the insert's pen ADVANCE (its glyph advances plus
      // spaces), not its ink width: ink misses the right side bearing, and
      // keystroke by keystroke the gap after a typed word closed up ("clearlya").
      // Where the emitted text really ends: each object's origin plus its own
      // advance. Recomputing the layout here with other space and glyph widths
      // than emitTextLine used pushed the following text onto a typed letter
      // or away from it.
      let emittedEnd: number | null = null;
      if (emittedTexts.length === ptrs.length && ptrs.length > 0) {
        emittedEnd = anchorX;
        ptrs.forEach((p, i) => {
          const origin = objOriginX(m, p) ?? anchorX;
          const own =
            textAdvance(emittedTexts[i]!, objFontPtr(m, p)) ?? measureObjRightEdgePt(m, p) - origin;
          emittedEnd = Math.max(emittedEnd!, origin + own);
        });
      }
      const insertFont = ptrs[0] ? objFontPtr(m, ptrs[0]) : 0;
      const advance = insertFont ? textAdvance(insertText, insertFont) : null;
      if (emittedEnd != null)
        measuredWidth = emittedEnd - anchorX + trailingWs(insertText) * spaceAdv;
      else if (advance != null) measuredWidth = advance;
      else measuredWidth += trailingWs(insertText) * spaceAdv;
      // Map emitted ptrs back to text. emitTextLine emits one ptr per
      // whitespace-separated WORD on the normal path.
      const insertWords: Array<{ text: string; start: number }> = [];
      {
        const wordRe = /\S+/g;
        let wm: RegExpExecArray | null;
        while ((wm = wordRe.exec(insertText)) !== null) {
          insertWords.push({ text: wm[0], start: wm.index });
        }
      }
      if (emittedTexts.length === ptrs.length) {
        // Exact: each object's own text, found in order in the insert. A guess
        // here (slicing the text evenly) mislabelled objects, and the next
        // keystroke removed the wrong ones and left old text on the page.
        let cursor = 0;
        for (let i = 0; i < ptrs.length; i++) {
          const piece = emittedTexts[i]!;
          const found = insertText.indexOf(piece, cursor);
          const start = found >= 0 ? found : cursor;
          cursor = start + piece.length;
          const bnds = objBoundsLR(m, ptrs[i], anchorX);
          newMergedFromPtrs.push(ptrs[i]);
          newMergedFromTexts.push(piece);
          newMergedFromBounds.push({ x: bnds.x, right: bnds.right });
          newMergedFromCharStarts.push(op.startBIdx + start);
          insertedPtrs.push(ptrs[i]);
        }
      } else if (ptrs.length === insertWords.length) {
        for (let i = 0; i < ptrs.length; i++) {
          const word = insertWords[i];
          if (!word) {
            try {
              m.FPDFPage_RemoveObject(page.pagePtr, ptrs[i]);
            } catch {
              /* best-effort */
            }
            continue;
          }
          const bnds = objBoundsLR(m, ptrs[i], anchorX);
          newMergedFromPtrs.push(ptrs[i]);
          newMergedFromTexts.push(word.text);
          newMergedFromBounds.push({ x: bnds.x, right: bnds.right });
          newMergedFromCharStarts.push(op.startBIdx + word.start);
          insertedPtrs.push(ptrs[i]);
        }
      } else {
        // Per-char (or mismatched) emit: slice the insert text across ptrs.
        let runningCursor = anchorX;
        const charsPerPtr = Math.max(1, Math.floor(insertText.length / Math.max(1, ptrs.length)));
        let charCursor = 0;
        for (let i = 0; i < ptrs.length; i++) {
          const sliceWidth = measuredWidth / ptrs.length;
          const isLast = i === ptrs.length - 1;
          const sliceText = isLast
            ? insertText.slice(charCursor)
            : insertText.slice(
                charCursor,
                toCodePointBoundary(insertText, charCursor + charsPerPtr),
              );
          newMergedFromPtrs.push(ptrs[i]);
          newMergedFromTexts.push(sliceText);
          newMergedFromBounds.push({
            x: runningCursor,
            right: runningCursor + sliceWidth,
          });
          newMergedFromCharStarts.push(op.startBIdx + charCursor);
          insertedPtrs.push(ptrs[i]);
          runningCursor += sliceWidth;
          charCursor += sliceText.length;
        }
      }
      lastEnd = anchorX + measuredWidth;
      // Update offset: * anchored (mixed-replacement): delta vs original
      // sub-run width.
      if (origBounds) {
        // A deleted anchor gives back its whole ADVANCE (the pen moved that
        // far past it), like absorbDeletesBefore does for other deletions.
        const origWidth =
          plan.subRunStatus[anchorIdx!] === 'all-deleted'
            ? advanceOf(anchorIdx!)
            : origBounds.right - origBounds.x;
        offset += measuredWidth - origWidth;
      } else if (beforeBounds) {
        offset += measuredWidth;
      } else {
        // Leading ghost spaces were already a gap on the page before this insert:
        // they move with it, they do not push the following text a second time.
        offset += measuredWidth;
      }
    }
  }

  page.markNeedsGenerate();

  if (newMergedFromBounds.length > 0) {
    firstX = newMergedFromBounds[0].x;
  }

  // newMergedFromCharStarts is populated inline by the ops walk above.

  return {
    newMergedFromPtrs,
    newMergedFromTexts,
    newMergedFromBounds,
    newMergedFromCharStarts,
    insertedPtrs,
    newBoundsX: firstX,
    newBoundsWidth: lastEnd - firstX,
  };
}

/** Paragraph-aware partial edit. */
export interface ParagraphEditPlan {
  /** Per-slot per-line plan, parallel to `run.paragraphLineSlots`. */
  perSlot: Array<{
    slotIdx: number;
    plan: PartialEditPlan | null;
    nextLine: string;
  }>;
  /** Per-VISUAL-line next text, parallel to `run.paragraphLineSlots`. */
  nextLines: string[];
  /** Snapshot of the rep's slots for revert. */
  prevSlots: ParagraphLineSlot[];
}

/** Count occurrences of a single char in a string. */
function countChar(s: string, ch: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) if (s[i] === ch) n++;
  return n;
}

/** True when a plan would SetText whitespace in place via a "modify" op. */
export function planModifiesWhitespace(plan: PartialEditPlan): boolean {
  return plan.ops.some((op) => op.type === 'modify' && !!op.text && /\s/.test(op.text));
}

/** Text origin x (matrix translation) of a page-level object, or null. */
export function objOriginX(
  m: import('@embedpdf/pdfium').WrappedPdfiumModule,
  ptr: number,
): number | null {
  if (!ptr) return null;
  const buf = m.pdfium.wasmExports.malloc(6 * 4);
  try {
    return m.FPDFPageObj_GetMatrix(ptr, buf) ? m.pdfium.getValue(buf + 16, 'float') : null;
  } catch {
    return null;
  } finally {
    m.pdfium.wasmExports.free(buf);
  }
}

/** Read a text object's own font handle (0 when unavailable). */
export function objFontPtr(m: import('@embedpdf/pdfium').WrappedPdfiumModule, ptr: number): number {
  const fontMod = m as unknown as FontReadingModule;
  if (!ptr || !fontMod.FPDFTextObj_GetFont) return 0;
  try {
    return fontMod.FPDFTextObj_GetFont(ptr) || 0;
  } catch {
    return 0;
  }
}

// Pick the member object whose text shares the most characters with the text
// about to be emitted, and return ITS font handle.
/**
 * The best font handle for `targetText` taken from the OTHER lines of the same
 * paragraph, nearest line first.
 *
 * Only lines whose slot carries the same `fontId` are considered, so a bold or
 * italic sub-run inside the paragraph cannot lend its face to plain body text.
 * Returns 0 when nothing matches, leaving the caller on its normal fallback.
 */
function siblingFontPtrForText(
  m: import('@embedpdf/pdfium').WrappedPdfiumModule,
  slots: ParagraphLineSlot[],
  selfIndex: number,
  fontId: string,
  targetText: string,
): number {
  const order = slots
    .map((s, i) => ({ s, i }))
    .filter(({ s, i }) => i !== selfIndex && s.fontId === fontId)
    .sort((a, b) => Math.abs(a.i - selfIndex) - Math.abs(b.i - selfIndex));
  for (const { s } of order) {
    const ptr = bestFontPtrForText(m, s.mergedFromPtrs, s.mergedFromTexts, targetText);
    if (ptr) return ptr;
  }
  return 0;
}

export function bestFontPtrForText(
  m: import('@embedpdf/pdfium').WrappedPdfiumModule,
  ptrs: number[],
  texts: string[],
  targetText: string,
): number {
  const want = new Set([...targetText].filter((c) => c.trim().length > 0));
  let bestPtr = 0;
  let bestScore = 0;
  for (let i = 0; i < ptrs.length; i++) {
    const ptr = ptrs[i];
    if (!ptr) continue;
    let score = 0;
    for (const c of texts[i] ?? '') if (want.has(c)) score += 1;
    if (score > bestScore) {
      bestScore = score;
      bestPtr = ptr;
    }
  }
  if (bestPtr) {
    const font = objFontPtr(m, bestPtr);
    if (font) return font;
  }
  for (const ptr of ptrs) {
    const font = objFontPtr(m, ptr);
    if (font) return font;
  }
  return 0;
}

// Locate the single contiguous edit between `prev` and `next` via a
// prefix/suffix scan.
export function diffSpan(
  prev: string,
  next: string,
): { start: number; prevEnd: number; nextEnd: number } {
  const minLen = Math.min(prev.length, next.length);
  let start = 0;
  while (start < minLen && prev[start] === next[start]) start++;
  let end = 0;
  while (end < minLen - start && prev[prev.length - 1 - end] === next[next.length - 1 - end]) {
    end++;
  }
  return { start, prevEnd: prev.length - end, nextEnd: next.length - end };
}

// Verify the slot char ranges exactly tile `text` with one-char separators
// between visual lines` per slot, a single separator at each `endChar`.
function slotsTileText(slots: ParagraphLineSlot[], text: string): boolean {
  if (slots.length === 0) return false;
  if (slots[0].startChar !== 0) return false;
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (s.endChar < s.startChar || s.endChar > text.length) return false;
    if (i > 0 && s.startChar !== slots[i - 1].endChar + 1) return false;
  }
  return slots[slots.length - 1].endChar === text.length;
}

/** The edit of one line of a paragraph; null has just this line emitted again. */
export function planLine(
  run: TextRun,
  slot: ParagraphLineSlot,
  prevLine: string,
  nextLine: string,
): PartialEditPlan | null {
  // e.g. an empty line the user just typed the first character into
  if (slot.mergedFromPtrs.length === 0) return null;
  const slotView = makeSlotView(run, slot, prevLine);
  const plan = planPartialEdit(slotView, prevLine, nextLine, { rebuildInterior: true });
  // An in-place "modify" op re-SetTexts a sub-run's surviving chars.
  return plan && !planModifiesWhitespace(plan) ? plan : null;
}

export function planParagraphEdit(
  run: TextRun,
  prevText: string,
  nextText: string,
): ParagraphEditPlan | null {
  const slots = run.paragraphLineSlots;
  if (slots.length < 2) return null;
  if (prevText === nextText) return null;
  // Slot ranges are code-unit offsets. Only refuse astral text when a slot
  // boundary would cut a pair; the per-line planPartialEdit re-checks the rest.
  const astral = hasAnySurrogate(prevText) || hasAnySurrogate(nextText);
  if (astral) {
    if (!isWellFormedUtf16(prevText) || !isWellFormedUtf16(nextText)) {
      return null;
    }
    for (const s of slots) {
      if (
        !isCodePointBoundary(prevText, s.startChar) ||
        !isCodePointBoundary(prevText, s.endChar)
      ) {
        return null;
      }
    }
  }
  // Per-VISUAL-line text comes from the slot char ranges.
  if (!slotsTileText(slots, prevText)) return null;
  const prevLines = slots.map((s) => prevText.slice(s.startChar, s.endChar));

  // A change in the count of hard breaks ("\n") is a structural line add/remove
  // the slot model can't express; let the line-edit path handle it.
  if (countChar(prevText, '\n') !== countChar(nextText, '\n')) return null;

  // The edit must be confined to a single visual line.
  const span = diffSpan(prevText, nextText);
  let hitSlot = -1;
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (span.start >= s.startChar && span.prevEnd <= s.endChar) {
      hitSlot = i;
      break;
    }
  }
  if (hitSlot < 0) return null;

  // Only the hit slot's text changes; its new length shifts by the edit
  // delta. Every other visual line is untouched.
  const delta = nextText.length - prevText.length;
  const nextLines = prevLines.slice();
  const hit = slots[hitSlot];
  nextLines[hitSlot] = nextText.slice(hit.startChar, hit.endChar + delta);

  const prevLine = prevLines[hitSlot];
  const nextLine = nextLines[hitSlot];
  if (prevLine === nextLine) return null;

  return {
    perSlot: [{ slotIdx: hitSlot, plan: planLine(run, hit, prevLine, nextLine), nextLine }],
    nextLines,
    prevSlots: slots.map((s) => cloneSlot(s)),
  };
}

interface ParagraphEditApplyResult {
  newSlots: ParagraphLineSlot[];
  insertedPtrs: number[];
  newBoundsX: number;
  newBoundsWidth: number;
}

export function applyParagraphEditPlan(
  doc: EditorDocument,
  page: Page,
  run: TextRun,
  paraPlan: ParagraphEditPlan,
): ParagraphEditApplyResult {
  const m = doc.module;
  warmOnPageAdvances(m, page.pagePtr);
  // Per-VISUAL-line next text from the plan (slot-range derived).
  const lines = paraPlan.nextLines;
  const newSlots: ParagraphLineSlot[] = run.paragraphLineSlots.map((s) => cloneSlot(s));
  const planBySlot = new Map<number, { plan: PartialEditPlan | null; nextLine: string }>();
  for (const entry of paraPlan.perSlot) {
    planBySlot.set(entry.slotIdx, {
      plan: entry.plan,
      nextLine: entry.nextLine,
    });
  }

  const allInsertedPtrs: number[] = [];
  let minX = Infinity;
  let maxRight = -Infinity;

  for (let i = 0; i < newSlots.length; i++) {
    const slot = newSlots[i];
    const lineText = lines[i] ?? '';
    const planEntry = planBySlot.get(i);
    if (!planEntry) {
      // Unchanged line - keep slot data, just update bounds tracking.
      if (slot.mergedFromBounds.length > 0) {
        const first = slot.mergedFromBounds[0];
        const last = slot.mergedFromBounds[slot.mergedFromBounds.length - 1];
        if (first.x < minX) minX = first.x;
        if (last.right > maxRight) maxRight = last.right;
      }
      continue;
    }

    if (planEntry.plan === null) {
      // Fresh-emit line: this line couldn't be partially edited.
      const leftX = slot.matrixE;
      // Read the font handle BEFORE the objects are removed.
      const reuseFontPtr =
        bestFontPtrForText(m, slot.mergedFromPtrs, slot.mergedFromTexts, lineText) ||
        // A line the user just created with Enter owns no objects yet, so the
        // search above has nothing to score and returns 0 - which re-emits it
        // in Helvetica while the paragraph around it keeps the document's own
        // face. Its SIBLING lines carry exactly the face it should inherit.
        siblingFontPtrForText(m, newSlots, i, slot.fontId, lineText);
      for (const ptr of slot.mergedFromPtrs) {
        if (ptr) removeOriginal(m, page.pagePtr, ptr);
      }
      const fallbackFamily = fallbackFamilyFor(run.fontId);
      if (lineText.length > 0) {
        const emittedTexts: string[] = [];
        const ptrs = emitTextLine({
          outTexts: emittedTexts,
          doc,
          page,
          text: lineText,
          x: leftX,
          y: slot.baselineY,
          fontSize: slot.fontSize,
          fill: run.fill,
          ...inkFromRun(run),
          originalFontPtr: reuseFontPtr,
          originalFontSubset: slot.fontSubset,
          charSpacingPt: run.charSpacingPt,
          fallbackFamily,
        });
        const built = buildSlotMerged(m, ptrs, lineText, leftX, emittedTexts);
        slot.mergedFromPtrs = built.ptrs;
        slot.mergedFromTexts = built.texts;
        slot.mergedFromBounds = built.bounds;
        slot.mergedFromCharStarts = built.charStarts;
        // Only drop to a base-14 identity when the source font wasn't reused;
        // otherwise keep the slot's font so the NEXT edit reuses it again.
        if (reuseFontPtr === 0) {
          slot.fontId = fallbackFontIdFor(fallbackFamily);
          slot.fontSubset = false;
        }
        slot.containerPtr = 0;
        allInsertedPtrs.push(...ptrs);
        for (const b of built.bounds) {
          if (b.x < minX) minX = b.x;
          if (b.right > maxRight) maxRight = b.right;
        }
      } else {
        slot.mergedFromPtrs = [];
        slot.mergedFromTexts = [];
        slot.mergedFromBounds = [];
        slot.mergedFromCharStarts = [];
      }
      slot.endChar = slot.startChar + lineText.length;
      continue;
    }

    // Run the existing applyPartialEditPlan against the slot, emitting
    // at the slot's own baseline and starting from the slot's left x.
    const slotView = makeSlotView(run, slot, '');
    const result = applyPartialEditPlan(
      doc,
      page,
      slotView,
      planEntry.plan,
      slot.baselineY,
      slot.mergedFromBounds[0]?.x ?? slot.matrixE,
    );
    slot.mergedFromPtrs = result.newMergedFromPtrs;
    slot.mergedFromTexts = result.newMergedFromTexts;
    slot.mergedFromBounds = result.newMergedFromBounds;
    slot.mergedFromCharStarts = result.newMergedFromCharStarts;
    allInsertedPtrs.push(...result.insertedPtrs);
    if (result.newBoundsX < minX) minX = result.newBoundsX;
    if (result.newBoundsX + result.newBoundsWidth > maxRight) {
      maxRight = result.newBoundsX + result.newBoundsWidth;
    }
    // Update slot's char range against the new line text.
    slot.endChar = slot.startChar + lineText.length;
  }

  // Fix up startChar/endChar across all slots so each slot's range reflects the
  // new joined text.
  let cursor = 0;
  for (let i = 0; i < newSlots.length; i++) {
    const lineLen = (lines[i] ?? '').length;
    newSlots[i].startChar = cursor;
    newSlots[i].endChar = cursor + lineLen;
    cursor += lineLen + (i < newSlots.length - 1 ? 1 : 0);
  }

  // Re-flatten leaf ptrs from the updated slots so EditTextCommand's
  // removal pass can find every original sub-object next time.
  const leafPtrs: number[] = [];
  const leafContainers: number[] = [];
  for (const s of newSlots) {
    for (const p of s.mergedFromPtrs) {
      leafPtrs.push(p);
      leafContainers.push(s.containerPtr);
    }
  }
  run.paragraphLeafPtrs = leafPtrs;
  run.paragraphLeafContainers = leafContainers;

  return {
    newSlots,
    insertedPtrs: allInsertedPtrs,
    newBoundsX: isFinite(minX) ? minX : run.bounds.x,
    newBoundsWidth: isFinite(maxRight)
      ? maxRight - (isFinite(minX) ? minX : run.bounds.x)
      : run.bounds.width,
  };
}

// Build a synthetic TextRun "view" of a paragraph slot so the existing
// planPartialEdit / applyPartialEditPlan can operate on it.
function makeSlotView(run: TextRun, slot: ParagraphLineSlot, text: string): TextRun {
  return {
    ...run,
    text,
    fontId: slot.fontId,
    fontSize: slot.fontSize,
    fontSubset: slot.fontSubset,
    containerPtr: slot.containerPtr,
    matrix: { ...run.matrix, e: slot.matrixE, f: slot.baselineY },
    bounds: {
      x: slot.mergedFromBounds[0]?.x ?? slot.matrixE,
      y: run.bounds.y,
      width:
        (slot.mergedFromBounds[slot.mergedFromBounds.length - 1]?.right ?? slot.matrixE) -
        (slot.mergedFromBounds[0]?.x ?? slot.matrixE),
      height: slot.fontSize * 1.2,
    },
    mergedFromPtrs: slot.mergedFromPtrs,
    mergedFromTexts: slot.mergedFromTexts,
    mergedFromBounds: slot.mergedFromBounds,
    mergedFromCharStarts: slot.mergedFromCharStarts,
  } as TextRun;
}
