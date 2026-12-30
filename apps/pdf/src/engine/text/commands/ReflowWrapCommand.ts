// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
import type { Command } from '@/engine/text/commands/Command';
import type { EditorDocument } from '@/engine/text/model/EditorDocument';
import type { Page } from '@/engine/text/model/Page';
import type { ParagraphLineSlot, TextRun } from '@/engine/text/model/TextRun';
import { rotationFromMatrix } from '@/engine/text/commands/editTextHelpers';
import { LineObjects, type Line } from '@/engine/text/commands/lineObjects';
import {
  objBoundsLR,
  recordEdits,
  undoJournal,
  type EditJournal,
} from '@/engine/text/commands/partialEdit';
import { lettersOf } from '@/engine/text/commands/splitObject';
import { cloneParagraphLineSlot as cloneSlot } from '@/engine/text/model/TextRun';
import { byObject, glueOf, wordsOf, type Word } from '@/engine/text/pdfium/lineWords';
import { buildLineSlots } from '@/engine/text/pdfium/ParagraphGrouper';
import { fallbackFamilyFor } from '@/engine/text/util/fontCapability';

interface RunSnapshot {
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
  pdfiumObjPtr: number;
}

/** How far a line may stand over the edge before it is too wide. */
const SLACK_PT = 0.5;

/**
 * Break the lines of a run that are wider than `maxWidthPt`. The words with no room go before those of
 * the next line where the document had broken the paragraph for its width, else on a line of their
 * own; lines that are not too wide keep their objects (docs/spec/pdf-reading-ui.md).
 */
export class ReflowWrapCommand implements Command {
  readonly type = 'reflow-wrap';
  private readonly pageIndex: number;
  private readonly runId: string;
  private readonly maxWidthPt: number;
  private prev: RunSnapshot | null = null;
  private journal: EditJournal | null = null;
  private lastRevertExact = false;

  constructor(opts: { pageIndex: number; runId: string; maxWidthPt: number }) {
    this.pageIndex = opts.pageIndex;
    this.runId = opts.runId;
    this.maxWidthPt = opts.maxWidthPt;
  }

  apply(doc: EditorDocument): void {
    const page = doc.page(this.pageIndex);
    const run = page.findRun(this.runId);
    // the lines of a turned run do not run along x
    if (!run || this.maxWidthPt <= 0 || rotationFromMatrix(run.matrix)) return;
    const texts = run.text.split('\n');
    const slots = run.paragraphLineSlots.length
      ? run.paragraphLineSlots.map(cloneSlot)
      : buildLineSlots([run], [run.text]);
    if (slots.length !== texts.length || slots.some((slot) => slot.containerPtr)) return;
    const m = doc.module;
    for (const slot of slots)
      slot.mergedFromBounds = slot.mergedFromPtrs.map((ptr) => objBoundsLR(m, ptr, slot.matrixE));
    const lines = slots.map((slot, i) => ({ slot, text: texts[i]! }));
    const left = Math.min(...slots.flatMap((slot) => slot.mergedFromBounds.map(({ x }) => x)));
    // to the page's edge itself: a margin held back would break lines the document had room for
    const room = page.display.cropLeft + page.display.cropWidth - left;
    const edge = left + Math.min(this.maxWidthPt, Math.max(run.fontSize * 4, room));
    const lineHeight = run.paragraphLineHeight || run.fontSize * 1.2;
    const objects = new LineObjects(doc, page, run, fallbackFamilyFor(run.fontId));
    const { result: broken, journal } = recordEdits(() =>
      breakLines(doc, page, objects, lines, edge, lineHeight),
    );
    if (!broken) return;
    this.prev = snapshotRun(run);
    this.journal = journal;
    adoptLines(run, lines, lineHeight);
    run.dirty = true;
    page.markDirty();
    page.markNeedsGenerate();
  }

  revert(doc: EditorDocument): void {
    const page = doc.page(this.pageIndex);
    const run = page.findRun(this.runId);
    this.lastRevertExact = true;
    if (!run || !this.prev || !this.journal) return;
    undoJournal(doc.module, page.pagePtr, this.journal, []);
    this.lastRevertExact = this.journal.complete;
    restoreRun(run, this.prev);
    this.prev = null;
    run.dirty = true;
    page.markDirty();
    page.markNeedsGenerate();
  }

  revertedExactly(): boolean {
    return this.lastRevertExact;
  }

  describe(): string {
    return `Wrap ${this.runId}`;
  }

  // Share the edit coalesce key for this run so the auto-reflow that fires on
  // blur merges into the preceding typing burst's single undo step.
  coalesceKey(): string {
    return `edit-text:${this.pageIndex}:${this.runId}`;
  }

  // The gap between the last keystroke and the blur is the user's think-time,
  // so the 600ms coalesce window must not apply here.
  coalesceIgnoresTimeWindow(): boolean {
    return true;
  }
}

/** Break every line that goes over `edge`; false when there is none. */
function breakLines(
  doc: EditorDocument,
  page: Page,
  objects: LineObjects,
  lines: Line[],
  edge: number,
  lineHeight: number,
): boolean {
  const over = (right: number) => right > edge + SLACK_PT;
  let broken = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const { slot } = line;
    const right = Math.max(...slot.mergedFromBounds.map((b) => b.right));
    if (!over(right)) continue;
    const letters = byObject(lettersOf(doc.module, page.pagePtr));
    const words = (of: Line) =>
      wordsOf(of.text, of.slot.mergedFromPtrs, letters) ?? objectWords(of);
    const own = words(line);
    const first = own.findIndex((word, k) => k > 0 && over(word.right));
    const next = lines[i + 1];
    const [below] = next?.slot.softStart ? words(next) : [];
    const glue = next ? glueOf(line.text, next.text) : '';
    // an object that cannot be cut goes down whole
    const places = own.slice(1, first + 1).reverse();
    for (const { at, x } of places) {
      if (at !== places[0]!.at && !slot.mergedFromCharStarts.includes(at)) continue;
      const rest = right - x + objects.spaces(glue.length, slot);
      const runsOn = !!below && !over(next!.slot.matrixE + rest + below.right - below.x);
      const halves = runsOn
        ? objects.breakAt(line, at, next!.slot.matrixE, next!.slot.baselineY)
        : objects.breakAt(
            line,
            at,
            slot.matrixE + (slot.joinedShift ?? 0),
            slot.baselineY - lineHeight,
          );
      if (!halves) continue;
      const [head, tail] = halves;
      // the space at the break stays in its object, but the text ends before it
      head.text = head.text.trimEnd();
      const last = head.slot.mergedFromTexts.pop()!;
      head.slot.mergedFromTexts.push(
        last.slice(0, head.text.length - head.slot.mergedFromCharStarts.at(-1)!),
      );
      tail.slot.softStart = true;
      lines[i] = head;
      if (runsOn) {
        tail.slot.joinedShift = next!.slot.joinedShift;
        objects.append(tail, next!, glue);
        lines[i + 1] = tail;
      } else {
        for (let k = i + 1; k < lines.length; k++)
          lines[k] = objects.at(lines[k]!, lines[k]!.slot.baselineY - lineHeight);
        lines.splice(i + 1, 0, tail);
      }
      broken = true;
      break;
    }
  }
  return broken;
}

/** The objects of a line whose letters are not those of its text, each a word that is not cut. */
const objectWords = ({ slot, text }: Line): Word[] =>
  slot.mergedFromCharStarts.flatMap((at, k) =>
    at === 0 || /\s/.test(text[at - 1]!)
      ? [{ at, x: slot.mergedFromBounds[k]!.x, right: slot.mergedFromBounds[k]!.right }]
      : [],
  );

function adoptLines(run: TextRun, lines: Line[], lineHeight: number): void {
  const slots = lines.map(({ slot }) => slot);
  let at = 0;
  for (const { slot, text } of lines) {
    slot.startChar = at;
    slot.endChar = at + text.length;
    at = slot.endChar + 1;
  }
  run.text = lines.map(({ text }) => text).join('\n');
  run.paragraphLineSlots = slots;
  run.paragraphLineHeight = lineHeight;
  run.paragraphMemberPtrs = slots.map((slot) => slot.mergedFromPtrs[0] ?? 0);
  run.paragraphMemberContainers = slots.map(() => 0);
  run.paragraphMemberFs = slots.map((slot) => slot.baselineY);
  run.paragraphLeafPtrs = slots.flatMap((slot) => slot.mergedFromPtrs);
  run.paragraphLeafContainers = run.paragraphLeafPtrs.map(() => 0);
  const top = cloneSlot(slots[0]!);
  run.mergedFromPtrs = top.mergedFromPtrs;
  run.mergedFromTexts = top.mergedFromTexts;
  run.mergedFromBounds = top.mergedFromBounds;
  run.mergedFromCharStarts = top.mergedFromCharStarts;
  run.pdfiumObjPtr = top.mergedFromPtrs[0] ?? run.pdfiumObjPtr;
  run.matrix = { ...run.matrix, e: top.matrixE, f: top.baselineY };
  const bounds = slots.flatMap((slot) => slot.mergedFromBounds);
  const x = Math.min(...bounds.map((b) => b.x));
  const y = slots.at(-1)!.baselineY - run.fontSize * 0.25;
  run.bounds = {
    x,
    y,
    width: Math.max(...bounds.map((b) => b.right)) - x,
    height: top.baselineY + lineHeight - y,
  };
}

function snapshotRun(run: TextRun): RunSnapshot {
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
    pdfiumObjPtr: run.pdfiumObjPtr,
  };
}

function restoreRun(run: TextRun, prev: RunSnapshot): void {
  run.text = prev.text;
  run.matrix = { ...run.matrix, e: prev.matrixE, f: prev.matrixF };
  run.bounds = { ...prev.bounds };
  run.paragraphLineHeight = prev.paragraphLineHeight;
  run.paragraphMemberPtrs = [...prev.paragraphMemberPtrs];
  run.paragraphMemberContainers = [...prev.paragraphMemberContainers];
  run.paragraphMemberFs = [...prev.paragraphMemberFs];
  run.paragraphLeafPtrs = [...prev.paragraphLeafPtrs];
  run.paragraphLeafContainers = [...prev.paragraphLeafContainers];
  run.paragraphLineSlots = prev.paragraphLineSlots.map(cloneSlot);
  run.mergedFromPtrs = [...prev.mergedFromPtrs];
  run.mergedFromTexts = [...prev.mergedFromTexts];
  run.mergedFromBounds = prev.mergedFromBounds.map((b) => ({ ...b }));
  run.mergedFromCharStarts = [...prev.mergedFromCharStarts];
  run.pdfiumObjPtr = prev.pdfiumObjPtr;
}
