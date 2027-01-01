// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
// Modified by GladOffice.
import type { Command } from '@/engine/text/commands/Command';
import type { EditorDocument } from '@/engine/text/model/EditorDocument';
import { sampleBackground } from '@/engine/text/pdfium/BackgroundSampler';
import { inkOf } from '@/engine/text/pdfium/lineWords';
import { liftRunOutOfForms } from '@/engine/text/commands/liftFromForm';
import { emptySlot, relayLines } from '@/engine/text/commands/lineObjects';
import {
  UnwritableText,
  charcodesResolveFully,
  collectMemberPtrs,
  emitFillRect,
  emitTextLine,
  everyCharIn,
  inkFromRun,
  measureObjSpanPt,
  readObjTexts,
  rotationFromMatrix,
  planLineOrigins,
  emitRunLines,
} from '@/engine/text/commands/editTextHelpers';
import { withLineFonts } from '@/engine/text/commands/lineFonts';
import { warmOnPageAdvances } from '@/engine/text/commands/pageAdvances';
import {
  bestFontPtrForText,
  applyParagraphEditPlan,
  applyPartialEditPlan,
  objBoundsLR,
  objFontPtr,
  planParagraphEdit,
  planPartialEdit,
  recordEdits,
  removeOriginal,
  undoJournal,
  type EditJournal,
  type ParagraphEditPlan,
} from '@/engine/text/commands/partialEdit';
import { objectsOf } from '@/engine/text/commands/splitObject';
import { fallbackFamilyFor, fallbackFontIdFor } from '@/engine/text/util/fontCapability';
import type { Page } from '@/engine/text/model/Page';
import type { ParagraphLineSlot, TextRun } from '@/engine/text/model/TextRun';
import { cloneParagraphLineSlot as cloneSlot } from '@/engine/text/model/TextRun';

/** A run's model before an edit, for the undo. */
interface RunModelSnapshot {
  text: string;
  matrixE: number;
  matrixF: number;
  bounds: { x: number; y: number; width: number; height: number };
  paragraphLineHeight: number;
  paragraphMemberPtrs: number[];
  paragraphMemberContainers: number[];
  paragraphMemberFs: number[];
  paragraphLeafPtrs: number[];
  paragraphLeafContainers: number[];
  paragraphLineSlots: ParagraphLineSlot[];
  mergedFromPtrs: number[];
  mergedFromTexts: string[];
  mergedFromBounds: Array<{ x: number; right: number }>;
  mergedFromCharStarts: number[];
  fontId: string;
  fontSubset: boolean;
  pdfiumObjPtr: number;
  coverRectPtr: number;
}

/** Whether `a` and `b` have the same letters. Their order is left out: PDFium reads Hebrew turned round. */
function sameLetters(a: string[], b: string[]): boolean {
  const [one, other] = [a, b].map((texts) =>
    [...inkOf(texts.join('')).normalize('NFKC')].sort().join(''),
  );
  return one === other;
}

/** Edit a text run. */
export class EditTextCommand implements Command {
  readonly type = 'edit-text';
  private readonly pageIndex: number;
  private readonly runId: string;
  private readonly nextText: string;
  private prevText: string | null = null;

  /** The run before the edit, and what the edit did to the objects of the page. */
  private made: { before: RunModelSnapshot; journal: EditJournal; added: number[] } | null = null;
  private notMade = false;

  /** The edit was not made: the page would not have had the text asked for. */
  refused(): boolean {
    return this.notMade;
  }

  revertedExactly(): boolean {
    return true;
  }

  constructor(opts: { pageIndex: number; runId: string; nextText: string }) {
    this.pageIndex = opts.pageIndex;
    this.runId = opts.runId;
    this.nextText = opts.nextText;
  }

  apply(doc: EditorDocument): void {
    const page = doc.page(this.pageIndex);
    const run = page.findRun(this.runId);
    if (!run) return;
    if (this.prevText === null) this.prevText = run.text;
    // No-op edit: a contentEditable insert can fire several `input` events for
    // one keystroke burst, re-dispatching the SAME final text.
    if (this.prevText === this.nextText) return;

    // Text in a form XObject becomes page text before anything is planned or
    // snapshotted, so every path below (and undo) sees page objects only.
    const inForm = run.containerPtr || run.paragraphLineSlots.some((s) => s.containerPtr);
    this.notMade = !!inForm && !liftRunOutOfForms(doc.module, page, run);
    if (this.notMade) return;

    const m = doc.module;
    const before = snapshotRunModel(run);
    const old = new Set(objectsOf(m, page.pagePtr));
    const own = new Set([
      ...collectMemberPtrs(run),
      ...run.mergedFromPtrs,
      ...run.paragraphLineSlots.flatMap((slot) => slot.mergedFromPtrs),
    ]);
    const present = [...own].filter((ptr) => old.has(ptr));
    const was = readObjTexts(m, page.pagePtr, present);
    let failure: unknown;
    const { journal } = recordEdits(() => {
      try {
        const fonts = present.map((ptr) => objFontPtr(m, ptr)).filter(Boolean);
        withLineFonts(fonts, () => this.make(doc, page, run));
      } catch (error) {
        failure = error;
      }
    });
    const added = objectsOf(m, page.pagePtr).filter((ptr) => !old.has(ptr));
    this.made = { before, journal, added };

    // Every way of an edit ends here: what the page has instead of the old objects is the text asked for.
    const gone = new Set(journal.removed.map(({ ptr }) => ptr));
    const written = added.filter((ptr) => !journal.halves.has(ptr));
    const halves = added.filter((ptr) => journal.halves.has(ptr));
    const done =
      !failure &&
      sameLetters(
        [this.nextText, ...present.map((ptr, i) => (gone.has(ptr) ? (was[i] ?? '') : ''))],
        [
          this.prevText,
          ...readObjTexts(m, page.pagePtr, written, true).map((text) => text ?? ''),
          ...readObjTexts(m, page.pagePtr, halves).map((text) => text ?? ''),
        ],
      );
    if (done) return;
    this.notMade = true;
    this.revert(doc);
    if (failure && !(failure instanceof UnwritableText)) throw failure;
  }

  private make(doc: EditorDocument, page: Page, run: TextRun): void {
    const prevText = run.text;
    // A run rotated within the page can't use the surgical partial/paragraph
    // paths - those assume horizontal layout.
    const isRotated = !!rotationFromMatrix(run.matrix);

    // PARAGRAPH-AWARE PARTIAL PATH: paragraphs (multi-line runs) keep per-line
    // sub-run data in `paragraphLineSlots`.
    if (run.paragraphLineSlots.length > 1 && !isRotated) {
      const paraPlan = planParagraphEdit(run, prevText, this.nextText);
      if (paraPlan) {
        this.editParagraph(doc, page, run, paraPlan);
        return;
      }
    }

    // PARAGRAPH LINE ADD/REMOVE PATH.
    if (prevText.length > 0 && run.paragraphLineSlots.length >= 1 && !isRotated) {
      const prevLines = prevText.split(/\r?\n/);
      const nextLines = this.nextText.split(/\r?\n/);
      if (prevLines.length !== nextLines.length) {
        if (run.paragraphLineSlots.length === prevLines.length) {
          // Slots map 1:1 to lines (a grow-mode paragraph) - diff per line.
          const lineHeight = run.paragraphLineHeight || run.fontSize * 1.2;
          const family = fallbackFamilyFor(run.fontId);
          const plan = relayLines(doc, page, run, prevLines, nextLines, lineHeight, family);
          this.editParagraph(doc, page, run, plan);
          const slots = run.paragraphLineSlots;
          run.paragraphMemberPtrs = slots.map((slot) => slot.mergedFromPtrs[0] ?? 0);
          run.paragraphMemberContainers = slots.map(() => 0);
          run.paragraphMemberFs = slots.map((slot) => slot.baselineY);
          run.paragraphLineHeight = lineHeight;
          const [{ matrixE: e, baselineY: f }] = slots;
          run.matrix = { ...run.matrix, e, f };
          run.bounds = {
            ...run.bounds,
            y: f - (slots.length - 1) * lineHeight - run.fontSize * 0.25,
            height: slots.length * lineHeight + run.fontSize * 0.25,
          };
          return;
        }
        if (
          this.nextText.startsWith(prevText) &&
          /^\r?\n/.test(this.nextText.slice(prevText.length))
        ) {
          // Soft-wrapped paragraph: can't diff per line.
          this.applyParagraphAppend(doc, page, run, prevText);
          run.text = this.nextText;
          run.dirty = true;
          page.markDirty();
          page.markNeedsGenerate();
          return;
        }
      }
    }

    // SURGICAL DIFF PATH (single-line).
    if (
      run.mergedFromPtrs.length > 0 &&
      run.paragraphLineSlots.length < 2 &&
      !/\r?\n/.test(this.nextText) &&
      !isRotated
    ) {
      const partial = planPartialEdit(run, prevText, this.nextText, {
        rebuildInterior: true,
      });
      if (partial) {
        const result = applyPartialEditPlan(doc, page, run, partial);
        run.mergedFromPtrs = result.newMergedFromPtrs;
        run.mergedFromTexts = result.newMergedFromTexts;
        run.mergedFromBounds = result.newMergedFromBounds;
        run.mergedFromCharStarts = result.newMergedFromCharStarts;
        run.bounds = {
          ...run.bounds,
          x: result.newBoundsX,
          width: clampWidthToPage(result.newBoundsX, result.newBoundsWidth, page),
        };
        if (result.newMergedFromPtrs.length > 0) {
          run.pdfiumObjPtr = result.newMergedFromPtrs[0];
        }
        run.text = this.nextText;
        run.dirty = true;
        page.markDirty();
        return;
      }
    }

    const fallbackFamily = fallbackFamilyFor(run.fontId);
    const m = doc.module;

    const bg = sampleBackground(m, page, run.bounds);
    // \r/\n are split into separate output lines, so they must NOT gate font
    // reuse.
    const safeChars = everyCharIn(this.nextText.replace(/[\r\n]/g, ''), prevText);
    // Reusing the source font handle works when every nextText char already
    // appears in prevText, which guarantees a glyph. That proxy is strict: it
    // threw away a fully embedded face the moment a NEW letter was typed. So
    // also accept the case where the charcodes provably resolve for the whole
    // string, which is exactly what the emit path needs to succeed.
    const candidateFontPtr = run.pdfiumObjPtr ? safeGetFont(m, run.pdfiumObjPtr) : 0;
    // An embedded face is kept even for letters it may lack: emitTextLine checks
    // every word it writes and substitutes only the letters the font cannot draw.
    // Dropping the face here changed the font of the whole line whenever one new
    // letter was typed.
    const candidateEmbedded =
      candidateFontPtr !== 0 && doc.module.FPDFFont_GetIsEmbedded(candidateFontPtr) === 1;
    const canReuseFont =
      run.containerPtr === 0 &&
      (safeChars ||
        candidateEmbedded ||
        charcodesResolveFully(
          m,
          candidateFontPtr,
          this.nextText.replace(/[\r\n]/g, ''),
          page.pagePtr,
          doc.docPtr,
        ));
    // Borrow the font of the member sharing the most chars with the new text.
    const borrowPtrs = collectMemberPtrs(run);
    const borrowTexts =
      run.mergedFromTexts.length === borrowPtrs.length
        ? run.mergedFromTexts
        : borrowPtrs.map(() => run.text);
    const originalFontPtr = canReuseFont
      ? bestFontPtrForText(m, borrowPtrs, borrowTexts, this.nextText) ||
        (run.pdfiumObjPtr ? safeGetFont(m, run.pdfiumObjPtr) : 0)
      : 0;

    // Detach any cover rect that a PRIOR overlay edit left on the page.
    if (run.coverRectPtr) removeOriginal(m, page.pagePtr, run.coverRectPtr);
    run.coverRectPtr = 0;

    // Measure the page's glyph advances BEFORE the source objects go away:
    // for a Type 3 face this is the only place a real advance can come from.
    warmOnPageAdvances(m, page.pagePtr);

    const removed = borrowPtrs.map((ptr) => !!ptr && removeOriginal(m, page.pagePtr, ptr));

    // Only stamp a cover rect when the sampler is CONFIDENT it found a uniform
    // background colour.
    if (removed.includes(false) && bg.confident)
      run.coverRectPtr = emitFillRect(m, page, run.bounds, bg.fill);

    const outputLines = this.nextText.split(/\r?\n/);
    const lineHeight = run.paragraphLineHeight > 0 ? run.paragraphLineHeight : run.fontSize * 1.2;
    // One "line anchor" ptr per output line; plus any extra per-word ptrs from
    // space preservation, kept for leaf removal on subsequent edits.
    const lineAnchorPtrs: number[] = [];
    const lineAnchorYs: number[] = [];
    const allEmittedPtrs: number[] = [];
    // Per-line emit metadata used to rebuild paragraphLineSlots so the NEXT
    // edit can route back through paragraph-aware partial-edit instead of.
    const perLineEmits: Array<{
      ptrs: number[];
      texts: string[];
      text: string;
      x: number;
      y: number;
    }> = [];
    const emitted = emitRunLines({
      doc,
      page,
      run,
      lines: outputLines,
      origins: planLineOrigins(run, outputLines.length, lineHeight),
      originalFontPtr,
      originalFontSubset: run.fontSubset,
      fallbackFamily,
    });
    for (const line of emitted) {
      // Empty lines keep a placeholder slot; a FAILED emit is dropped entirely.
      if (line.text.length === 0) {
        perLineEmits.push({
          ptrs: [],
          texts: [],
          text: '',
          x: line.x,
          y: line.y,
        });
        continue;
      }
      if (line.ptrs.length === 0) {
        // A line whose emit produced nothing still owns its character range.
        // Skipping it shifts every later slot onto the wrong line of run.text.
        perLineEmits.push({
          ptrs: [],
          texts: [],
          text: line.text,
          x: line.x,
          y: line.y,
        });
        continue;
      }
      allEmittedPtrs.push(...line.ptrs);
      lineAnchorPtrs.push(line.ptrs[0]);
      lineAnchorYs.push(line.y);
      perLineEmits.push({
        ptrs: line.ptrs,
        texts: line.texts,
        text: line.text,
        x: line.x,
        y: line.y,
      });
    }

    if (lineAnchorPtrs.length > 0) {
      run.pdfiumObjPtr = lineAnchorPtrs[0];
      if (originalFontPtr === 0) {
        run.fontId = fallbackFontIdFor(fallbackFamily);
        run.fontSubset = false;
      } else {
        // Borrow path: the new objects use the borrowed font handle.
        run.fontSubset = false;
      }
      run.paragraphMemberPtrs = lineAnchorPtrs;
      run.paragraphMemberContainers = lineAnchorPtrs.map(() => 0);
      run.paragraphMemberFs = [...lineAnchorYs];
      // Every per-word emit becomes a leaf - so the next edit's removal
      // pass cleans them up alongside the anchors.
      run.paragraphLeafPtrs = allEmittedPtrs;
      run.paragraphLeafContainers = allEmittedPtrs.map(() => 0);
      if (perLineEmits.length > 1) {
        // Remember the line height so paragraph-partial / future overlay
        // emits land at the same baselines we just established.
        run.paragraphLineHeight = lineHeight;
      }
    }

    run.mergedFromPtrs = [];
    // Clear the parallel arrays too: planPartialEdit bails on length mismatch.
    run.mergedFromTexts = [];
    run.mergedFromBounds = [];
    run.mergedFromCharStarts = [];
    // Rebuild paragraphLineSlots from the fresh emit so the next edit on this
    // paragraph can re-engage the font-preserving partial path.
    if (perLineEmits.length > 1) {
      const { paragraphLineSlots: before } = run;
      run.paragraphLineSlots = buildSlotsFromOverlayEmit(
        m,
        run,
        perLineEmits,
        originalFontPtr === 0 ? fallbackFontIdFor(fallbackFamily) : run.fontId,
      ).map((slot, i) => ({ ...slot, tag: before[i]?.tag }));
    } else {
      run.paragraphLineSlots = [];
    }
    // Don't reset paragraphLeafPtrs here - we just set them above to the
    // freshly-emitted chunks so the next overlay edit can remove them.
    // The emit replaced every object this run owns, so the old bounds can
    // describe geometry that is gone - a box narrower than its own glyphs
    // leaves the overlay unusable over correctly drawn text. Only ever GROW it
    // here: trailing whitespace legitimately extends a box past its ink, and
    // shrinking to the ink would erase that.
    const span = measureObjSpanPt(m, allEmittedPtrs);
    if (span) {
      const left = Math.min(run.bounds.x, span.left);
      const right = Math.max(run.bounds.x + run.bounds.width, span.right);
      run.bounds = { ...run.bounds, x: left, width: Math.max(0, right - left) };
    }
    run.text = this.nextText;
    run.dirty = true;
    page.markDirty();
    page.markNeedsGenerate();
  }

  revert(doc: EditorDocument): void {
    const page = doc.page(this.pageIndex);
    const run = page.findRun(this.runId);
    // a refused edit in a group has already been undone
    if (!run || !this.made) return;
    const { before, journal, added } = this.made;
    undoJournal(doc.module, page.pagePtr, journal, added);
    restoreRunModel(run, before);
    this.made = null;
    run.dirty = true;
    page.markDirty();
    page.markNeedsGenerate();
  }

  /** Edit the lines of a paragraph by `plan`. */
  private editParagraph(
    doc: EditorDocument,
    page: Page,
    run: TextRun,
    plan: ParagraphEditPlan,
  ): void {
    const result = applyParagraphEditPlan(doc, page, run, plan);
    run.paragraphLineSlots = result.newSlots;
    run.bounds = {
      ...run.bounds,
      x: result.newBoundsX,
      width: clampWidthToPage(result.newBoundsX, result.newBoundsWidth, page),
    };
    // Keep mergedFrom* synchronized with slot[0] so a later
    // single-line partial edit on the rep continues to work.
    const firstSlot = result.newSlots[0];
    run.mergedFromPtrs = [...firstSlot.mergedFromPtrs];
    run.mergedFromTexts = [...firstSlot.mergedFromTexts];
    run.mergedFromBounds = firstSlot.mergedFromBounds.map((b) => ({ ...b }));
    run.mergedFromCharStarts = [...firstSlot.mergedFromCharStarts];
    if (firstSlot.mergedFromPtrs.length > 0) {
      run.pdfiumObjPtr = firstSlot.mergedFromPtrs[0];
    }
    run.text = this.nextText;
    run.dirty = true;
    page.markDirty();
    page.markNeedsGenerate();
  }

  /** Apply a paragraph edit that APPENDED lines (Enter + text at the end). */
  private applyParagraphAppend(
    doc: EditorDocument,
    page: Page,
    run: TextRun,
    prevText: string,
  ): void {
    const m = doc.module;
    const slots = run.paragraphLineSlots;
    const lineHeight = run.paragraphLineHeight > 0 ? run.paragraphLineHeight : run.fontSize * 1.2;
    const leftX = slots[0]?.matrixE ?? run.matrix.e;
    const bottomBaseline = Math.min(run.matrix.f, ...slots.map((s) => s.baselineY));
    const fallbackFamily = fallbackFamilyFor(run.fontId);

    // The caller only routes here when the suffix is a pure newline-prefixed
    // append, so split keeps a leading "" entry for that first break, skipped.
    const appendedLines = this.nextText.slice(prevText.length).split(/\r?\n/);
    const newSlots: ParagraphLineSlot[] = [];
    const newLeaf: number[] = [];
    const newMemberPtrs: number[] = [];
    const newMemberFs: number[] = [];
    let cursor = prevText.length;
    let below = 0;
    for (let li = 1; li < appendedLines.length; li++) {
      const text = appendedLines[li];
      cursor += 1; // the "\n" separator before this line
      below += 1;
      const y = bottomBaseline - below * lineHeight;
      let slot: ParagraphLineSlot;
      if (text.length === 0) {
        slot = emptySlot(y, leftX, run, fallbackFamily);
        newMemberPtrs.push(0);
        newMemberFs.push(y);
      } else {
        const emittedTexts: string[] = [];
        const ptrs = emitTextLine({
          doc,
          page,
          text,
          x: leftX,
          y,
          fontSize: run.fontSize,
          fill: run.fill,
          ...inkFromRun(run),
          originalFontPtr: 0,
          charSpacingPt: run.charSpacingPt,
          fallbackFamily,
          outTexts: emittedTexts,
        });
        newLeaf.push(...ptrs);
        newMemberPtrs.push(ptrs[0] ?? 0);
        newMemberFs.push(y);
        slot = buildSlotForLine(
          m,
          ptrs,
          text,
          y,
          leftX,
          run,
          fallbackFontIdFor(fallbackFamily),
          emittedTexts,
        );
      }
      slot.startChar = cursor;
      slot.endChar = cursor + text.length;
      cursor += text.length;
      newSlots.push(slot);
    }

    // Preserve EVERY original object (fonts + layout intact); only append the
    // new lines. ReflowWrapCommand re-lines the whole paragraph on blur.
    run.paragraphLineSlots = [...slots.map(cloneSlot), ...newSlots];
    run.paragraphLeafPtrs = [...run.paragraphLeafPtrs, ...newLeaf];
    run.paragraphLeafContainers = [...run.paragraphLeafContainers, ...newLeaf.map(() => 0)];
    run.paragraphMemberPtrs = [...run.paragraphMemberPtrs, ...newMemberPtrs];
    run.paragraphMemberContainers = [
      ...run.paragraphMemberContainers,
      ...newMemberPtrs.map(() => 0),
    ];
    run.paragraphMemberFs = [...run.paragraphMemberFs, ...newMemberFs];
    run.paragraphLineHeight = lineHeight;
    run.bounds = {
      ...run.bounds,
      y: bottomBaseline - below * lineHeight - run.fontSize * 0.25,
      height: run.bounds.height + below * lineHeight,
    };
  }

  describe(): string {
    return `Type into ${this.runId}`;
  }

  /** Consecutive typing on the SAME run coalesces into one undo step. */
  coalesceKey(): string {
    return `edit-text:${this.pageIndex}:${this.runId}`;
  }

  /** The text this edit produced - lets the history compare adjacent edits. */
  get resultText(): string {
    return this.nextText;
  }

  // True when this edit's ENTIRE delta was one or more line breaks, i.e. the
  // user pressed Enter and changed nothing else.
  private isLineBreakOnlyInsertion(): boolean {
    if (this.prevText === null) return false;
    const inserted = insertedChunk(this.prevText, this.nextText);
    return inserted !== null && /^(?:\r?\n)+$/.test(inserted);
  }

  // "Press Enter, then type" is ONE logical action, so it must cost one undo -
  // which is what makes a bare line break merge forward here.
  coalesceIgnoresTimeWindow(previous: Command | null): boolean {
    if (!(previous instanceof EditTextCommand)) return false;
    if (this.prevText === null) return false;
    // Contiguity: this edit must start from exactly what that one produced.
    if (previous.resultText !== this.prevText) return false;
    return previous.isLineBreakOnlyInsertion();
  }
}

// The text `next` adds to `prev` when the change is a pure insertion at a
// single point, or null when it is anything else.
function insertedChunk(prev: string, next: string): string | null {
  if (next.length <= prev.length) return null;
  let head = 0;
  while (head < prev.length && prev[head] === next[head]) head++;
  let tail = 0;
  while (
    tail < prev.length - head &&
    prev[prev.length - 1 - tail] === next[next.length - 1 - tail]
  ) {
    tail++;
  }
  // Everything outside the inserted chunk must be untouched original text.
  if (head + tail !== prev.length) return null;
  return next.slice(head, next.length - tail);
}

/** Keep a run's model width from claiming space past the page's right edge. */
function clampWidthToPage(x: number, width: number, page: Page): number {
  // x/width are RAW PDF space, so the right edge is the CropBox right edge in
  // raw space.
  const rawRightEdge = page.display.cropLeft + page.display.cropWidth;
  const maxWidth = Math.max(0, rawRightEdge - x);
  return Math.min(width, maxWidth);
}

function safeGetFont(m: import('@embedpdf/pdfium').WrappedPdfiumModule, objPtr: number): number {
  const fn = (m as unknown as { FPDFTextObj_GetFont?: (p: number) => number }).FPDFTextObj_GetFont;
  if (!fn) return 0;
  try {
    return fn(objPtr);
  } catch {
    return 0;
  }
}

// Reconstruct `paragraphLineSlots` from the data the overlay loop just emitted.
function buildSlotsFromOverlayEmit(
  m: import('@embedpdf/pdfium').WrappedPdfiumModule,
  run: import('@/engine/text/model/TextRun').TextRun,
  perLineEmits: Array<{
    ptrs: number[];
    texts: string[];
    text: string;
    x: number;
    y: number;
  }>,
  fontId: string,
): import('@/engine/text/model/TextRun').ParagraphLineSlot[] {
  const slots = [];
  let cursor = 0;
  for (const emit of perLineEmits) {
    const text = emit.text;
    const startChar = cursor;
    const endChar = startChar + text.length;
    // Empty-line slot: no PDFium sub-objects, no bounds. matrixE + baselineY
    // carry the expected anchor for the next edit.
    if (emit.ptrs.length === 0 || text.length === 0) {
      slots.push({
        startChar,
        endChar,
        baselineY: emit.y,
        matrixE: emit.x,
        containerPtr: 0,
        fontId,
        fontSize: run.fontSize,
        fontSubset: false,
        mergedFromPtrs: [],
        mergedFromTexts: [],
        mergedFromBounds: [],
        mergedFromCharStarts: [],
      });
      cursor = endChar + 1;
      continue;
    }
    const mergedFromTexts: string[] = [];
    const mergedFromPtrs: number[] = [];
    const mergedFromBounds: Array<{ x: number; right: number }> = [];
    const mergedFromCharStarts: number[] = [];
    if (emit.texts.length === emit.ptrs.length) {
      // The emitter told us what each ptr carries. Never re-derive it: it emits
      // per word OR per character, and the word guess below silently dropped
      // every ptr past the word count, leaving those glyphs painted forever.
      let at = 0;
      for (let i = 0; i < emit.ptrs.length; i++) {
        const piece = emit.texts[i];
        const found = text.indexOf(piece, at);
        const start = found >= 0 ? found : at;
        mergedFromPtrs.push(emit.ptrs[i]);
        mergedFromTexts.push(piece);
        mergedFromBounds.push(objBoundsLR(m, emit.ptrs[i], run.matrix.e));
        mergedFromCharStarts.push(start);
        at = start + piece.length;
      }
    } else if (emit.ptrs.length === 1) {
      mergedFromPtrs.push(emit.ptrs[0]);
      mergedFromTexts.push(text);
      mergedFromBounds.push(objBoundsLR(m, emit.ptrs[0], run.matrix.e));
      mergedFromCharStarts.push(0);
    } else {
      const words = text.split(/(\s+)/).filter((w) => w.length > 0);
      const nonGapWords = words.filter((w) => !/^\s+$/.test(w));
      const used = Math.min(emit.ptrs.length, nonGapWords.length);
      let cur = 0;
      let wordIdx = 0;
      for (let i = 0; i < words.length; i++) {
        const w = words[i];
        if (/^\s+$/.test(w)) {
          cur += w.length;
          continue;
        }
        if (wordIdx >= used) {
          cur += w.length;
          wordIdx += 1;
          continue;
        }
        const ptr = emit.ptrs[wordIdx];
        mergedFromPtrs.push(ptr);
        mergedFromTexts.push(w);
        mergedFromBounds.push(objBoundsLR(m, ptr, run.matrix.e));
        mergedFromCharStarts.push(cur);
        cur += w.length;
        wordIdx += 1;
      }
    }
    slots.push({
      startChar,
      endChar,
      baselineY: emit.y,
      matrixE: run.matrix.e,
      containerPtr: 0,
      fontId,
      fontSize: run.fontSize,
      fontSubset: false,
      mergedFromPtrs,
      mergedFromTexts,
      mergedFromBounds,
      mergedFromCharStarts,
    });
    cursor = endChar + 1; // +1 for the "\n" separator
  }
  return slots;
}

/** Build a slot for a freshly-emitted line, mapping each ptr to its word. */
// Map the objects an emit produced back onto the line's text.
//
// One object per WORD is only what the base-14 path happens to produce; reusing
// an embedded font can route through the per-character branch instead, and
// assuming word alignment then filled the slot with empty sub-run texts and
// out-of-range char starts, which the NEXT edit's diff silently mis-sliced.
// `emitTextLine` reports what it wrote via outTexts; falling back to a text-page
// read would cost a full page extraction per line.
function sliceLineAcrossPtrs(
  ptrs: number[],
  text: string,
  emitted?: string[],
): Array<{ text: string; start: number }> {
  const out: Array<{ text: string; start: number }> = [];
  if (emitted && emitted.length === ptrs.length) {
    let cursor = 0;
    for (const chunk of emitted) {
      const at = chunk.length > 0 ? text.indexOf(chunk, cursor) : -1;
      const start = at >= 0 ? at : cursor;
      out.push({ text: chunk, start });
      cursor = start + chunk.length;
    }
    return out;
  }
  // No report from the emit: assume the base-14 shape, one object per word.
  const words: Array<{ text: string; start: number }> = [];
  const re = /\S+/g;
  let wm: RegExpExecArray | null;
  while ((wm = re.exec(text)) !== null) {
    words.push({ text: wm[0], start: wm.index });
  }
  for (let i = 0; i < ptrs.length; i += 1) {
    const w = words[i];
    out.push(w ? { ...w } : { text: '', start: text.length });
  }
  return out;
}

function buildSlotForLine(
  m: import('@embedpdf/pdfium').WrappedPdfiumModule,
  ptrs: number[],
  text: string,
  baselineY: number,
  leftX: number,
  run: TextRun,
  fontId: string,
  emitted?: string[],
): ParagraphLineSlot {
  const mergedFromPtrs: number[] = [];
  const mergedFromTexts: string[] = [];
  const mergedFromBounds: Array<{ x: number; right: number }> = [];
  const mergedFromCharStarts: number[] = [];
  const words = sliceLineAcrossPtrs(ptrs, text, emitted);
  for (let i = 0; i < ptrs.length; i++) {
    const w = words[i];
    const b = objBoundsLR(m, ptrs[i], leftX);
    mergedFromPtrs.push(ptrs[i]);
    mergedFromTexts.push(w ? w.text : '');
    mergedFromBounds.push({ x: b.x, right: b.right });
    mergedFromCharStarts.push(w ? w.start : text.length);
  }
  return {
    startChar: 0,
    endChar: text.length,
    baselineY,
    matrixE: leftX,
    containerPtr: 0,
    fontId,
    fontSize: run.fontSize,
    fontSubset: false,
    mergedFromPtrs,
    mergedFromTexts,
    mergedFromBounds,
    mergedFromCharStarts,
  };
}

function snapshotRunModel(run: TextRun): RunModelSnapshot {
  return {
    text: run.text,
    matrixE: run.matrix.e,
    matrixF: run.matrix.f,
    bounds: { ...run.bounds },
    paragraphLineHeight: run.paragraphLineHeight,
    paragraphMemberPtrs: [...run.paragraphMemberPtrs],
    paragraphMemberContainers: [...run.paragraphMemberContainers],
    paragraphMemberFs: [...run.paragraphMemberFs],
    paragraphLeafPtrs: [...run.paragraphLeafPtrs],
    paragraphLeafContainers: [...run.paragraphLeafContainers],
    paragraphLineSlots: run.paragraphLineSlots.map(cloneSlot),
    mergedFromPtrs: [...run.mergedFromPtrs],
    mergedFromTexts: [...run.mergedFromTexts],
    mergedFromBounds: run.mergedFromBounds.map((b) => ({ ...b })),
    mergedFromCharStarts: [...run.mergedFromCharStarts],
    fontId: run.fontId,
    fontSubset: run.fontSubset,
    pdfiumObjPtr: run.pdfiumObjPtr,
    coverRectPtr: run.coverRectPtr,
  };
}

function restoreRunModel(run: TextRun, snap: RunModelSnapshot): void {
  run.text = snap.text;
  run.coverRectPtr = snap.coverRectPtr;
  run.matrix = { ...run.matrix, e: snap.matrixE, f: snap.matrixF };
  run.bounds = { ...snap.bounds };
  run.paragraphLineHeight = snap.paragraphLineHeight;
  run.paragraphMemberPtrs = [...snap.paragraphMemberPtrs];
  run.paragraphMemberContainers = [...snap.paragraphMemberContainers];
  run.paragraphMemberFs = [...snap.paragraphMemberFs];
  run.paragraphLeafPtrs = [...snap.paragraphLeafPtrs];
  run.paragraphLeafContainers = [...snap.paragraphLeafContainers];
  run.paragraphLineSlots = snap.paragraphLineSlots.map(cloneSlot);
  run.mergedFromPtrs = [...snap.mergedFromPtrs];
  run.mergedFromTexts = [...snap.mergedFromTexts];
  run.mergedFromBounds = snap.mergedFromBounds.map((b) => ({ ...b }));
  run.mergedFromCharStarts = [...snap.mergedFromCharStarts];
  run.fontId = snap.fontId;
  run.fontSubset = snap.fontSubset;
  run.pdfiumObjPtr = snap.pdfiumObjPtr;
}
