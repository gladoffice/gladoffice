// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
import type { Command } from '@/engine/text/commands/Command';
import type { EditorDocument } from '@/engine/text/model/EditorDocument';
import { TextRun } from '@/engine/text/model/TextRun';
import { BLACK } from '@/engine/text/model/Color';
import { writeUtf16 } from '@/engine/text/pdfiumShim';
import {
  counterPageRotation,
  rotateObjectAbout,
  sanitizeForBase14,
  emitTextLine,
} from '@/engine/text/commands/editTextHelpers';
import { fallbackSegments } from '@/engine/fonts/fallback';
import { emitFallbackTextObject } from '@/engine/text/util/fallbackFont';
import { objectBounds } from '@/engine/pdfium/objects';

const DEFAULT_FAMILY = 'Helvetica';
const DEFAULT_SIZE = 12;

// Create a brand-new text object on the given page at the given page-space
// point.
export class InsertTextCommand implements Command {
  readonly type = 'insert-text';
  private readonly pageIndex: number;
  private readonly x: number;
  private readonly y: number;
  private readonly text: string;
  private createdRunId: string | null;
  private createdObjPtr: number;
  private createdObjPtrs: number[] = [];

  constructor(opts: { pageIndex: number; x: number; y: number; text?: string }) {
    this.pageIndex = opts.pageIndex;
    this.x = opts.x;
    this.y = opts.y;
    this.text = opts.text ?? 'Text';
    this.createdRunId = null;
    this.createdObjPtr = 0;
  }

  /** Returns the id of the run this command created, after apply. */
  get insertedRunId(): string | null {
    return this.createdRunId;
  }

  apply(doc: EditorDocument): void {
    const page = doc.page(this.pageIndex);
    const m = doc.module;

    // Base-14 (WinAnsi) can't render >U+00FF.
    const sanitized = sanitizeForBase14(this.text);
    let objPtr = 0;
    let ptrs: number[] = [];
    const texts: string[] = [];
    if ([...this.text].length > [...sanitized].length) {
      // Retain the single-object layout when one font covers the whole line.
      // Multiple fonts use the same measured advances as ordinary text edits.
      if (fallbackSegments(this.text).length > 1) {
        ptrs = emitTextLine({
          doc,
          page,
          text: this.text,
          x: this.x,
          y: this.y,
          fontSize: DEFAULT_SIZE,
          fill: BLACK,
          originalFontPtr: 0,
          outTexts: texts,
        });
      } else {
        const ptr = emitFallbackTextObject(
          doc,
          page,
          this.text,
          DEFAULT_SIZE,
          BLACK,
          this.x,
          this.y,
        );
        if (ptr) {
          ptrs = [ptr];
          texts.push(this.text);
        }
      }
      objPtr = ptrs[0] ?? 0;
    }
    if (!objPtr) {
      objPtr = m.FPDFPageObj_NewTextObj(doc.docPtr, DEFAULT_FAMILY, DEFAULT_SIZE);
      if (!objPtr) return;
      const textPtr = writeUtf16(m, sanitized);
      try {
        m.FPDFText_SetText(objPtr, textPtr);
      } finally {
        m.pdfium.wasmExports.free(textPtr);
      }
      m.FPDFPageObj_SetFillColor(objPtr, BLACK.r, BLACK.g, BLACK.b, BLACK.a);
      m.FPDFPageObj_Transform(objPtr, 1, 0, 0, 1, this.x, this.y);
      m.FPDFPage_InsertObject(page.pagePtr, objPtr);
      ptrs = [objPtr];
      texts.push(sanitized);
    }

    // On a /Rotate page, counter-rotate the new object about its anchor so it
    // reads upright in the displayed orientation rather than landing sideways.
    const rot = counterPageRotation(page.display.rotate);
    if (rot) for (const ptr of ptrs) rotateObjectAbout(m, ptr, this.x, this.y, rot.cos, rot.sin);
    const matrix = rot
      ? {
          a: rot.cos,
          b: rot.sin,
          c: -rot.sin,
          d: rot.cos,
          e: this.x,
          f: this.y,
        }
      : { a: 1, b: 0, c: 0, d: 1, e: this.x, f: this.y };

    const runId = `p${page.index}-new-${page.runs.length}-${objPtr}`;
    const run = new TextRun({
      id: runId,
      pageIndex: page.index,
      pdfiumObjPtr: objPtr,
      bounds: {
        x: this.x,
        y: this.y,
        width: this.text.length * DEFAULT_SIZE * 0.6,
        height: DEFAULT_SIZE * 1.2,
      },
      matrix,
      text: this.text,
      fontId: `base14:${DEFAULT_FAMILY}`,
      fontSize: DEFAULT_SIZE,
      fill: { ...BLACK },
      fontSubset: false,
    });
    run.tag = 'new';
    if (ptrs.length > 1) {
      run.mergedFromPtrs = ptrs;
      run.mergedFromTexts = texts;
      let start = 0;
      run.mergedFromCharStarts = texts.map((text) => {
        const found = this.text.indexOf(text, start);
        const at = found < 0 ? start : found;
        start = at + text.length;
        return at;
      });
    }
    if (doc.hostDocument && typeof m.FPDFPageObj_GetBounds === 'function') {
      const boxes = ptrs.map((ptr) => objectBounds(doc.hostDocument!, ptr));
      const left = Math.min(...boxes.map((b) => b.left)),
        right = Math.max(...boxes.map((b) => b.right));
      const bottom = Math.min(...boxes.map((b) => b.bottom)),
        top = Math.max(...boxes.map((b) => b.top));
      run.bounds = { x: left, y: bottom, width: right - left, height: top - bottom };
      if (ptrs.length > 1) run.mergedFromBounds = boxes.map((b) => ({ x: b.left, right: b.right }));
    }
    page.setRuns([...page.runs, run]);
    page.markDirty();
    page.markNeedsGenerate();

    this.createdRunId = runId;
    this.createdObjPtr = objPtr;
    this.createdObjPtrs = ptrs;
  }

  revert(doc: EditorDocument): void {
    if (!this.createdObjPtr) return;
    const page = doc.page(this.pageIndex);
    for (const ptr of this.createdObjPtrs) {
      doc.module.FPDFPage_RemoveObject(page.pagePtr, ptr);
      doc.module.FPDFPageObj_Destroy(ptr);
    }
    this.createdObjPtr = 0;
    this.createdObjPtrs = [];
    if (this.createdRunId) {
      page.setRuns(page.runs.filter((r) => r.id !== this.createdRunId));
    }
    page.markDirty();
    page.markNeedsGenerate();
  }
}
