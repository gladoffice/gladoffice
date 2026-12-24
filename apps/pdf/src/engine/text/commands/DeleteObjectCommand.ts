// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
import type { Command } from '@/engine/text/commands/Command';
import type { EditorDocument } from '@/engine/text/model/EditorDocument';
import type { TextRunSnapshot } from '@/engine/text/types';
import type { TextRun } from '@/engine/text/model/TextRun';
import {
  collectContainersByPtr,
  collectMemberPtrs,
  removeMemberPtrs,
} from '@/engine/text/commands/editTextHelpers';

/** Remove a run from the page model and from PDFium. */
interface CapturedPtr {
  ptr: number;
  containerPtr: number;
  /** Its place in the page's object list, -1 when it is inside a form. */
  index: number;
}

export class DeleteObjectCommand implements Command {
  readonly type = 'delete-object';
  private readonly pageIndex: number;
  private readonly runId: string;
  private snapshot: TextRunSnapshot | null;
  /** Every sub-object pointer + its container at apply time. */
  private cachedPtrs: CapturedPtr[];
  /** The live run instance, re-attached on revert to keep all fields intact. */
  private removedRun: TextRun | null = null;
  /** Its place among the page's runs, which Tab follows. */
  private place = 0;

  constructor(opts: { pageIndex: number; runId: string }) {
    this.pageIndex = opts.pageIndex;
    this.runId = opts.runId;
    this.snapshot = null;
    this.cachedPtrs = [];
  }

  apply(doc: EditorDocument): void {
    const page = doc.page(this.pageIndex);
    const run = page.findRun(this.runId);
    if (!run) return;
    if (this.snapshot === null) {
      this.snapshot = run.snapshot();
      this.removedRun = run;
      const memberPtrs = collectMemberPtrs(run);
      const containerByPtr = collectContainersByPtr(run);
      const m = doc.module;
      const objects = Array.from({ length: m.FPDFPage_CountObjects(page.pagePtr) }, (_, i) =>
        m.FPDFPage_GetObject(page.pagePtr, i),
      );
      this.cachedPtrs = [...new Set(memberPtrs)]
        .filter((ptr) => ptr)
        .map((ptr) => ({
          ptr,
          containerPtr: containerByPtr.get(ptr) ?? run.containerPtr,
          index: objects.indexOf(ptr),
        }))
        .sort((a, b) => a.index - b.index);
    }
    removeMemberPtrs(
      doc.module,
      page,
      this.cachedPtrs.map((c) => c.ptr),
      new Map(this.cachedPtrs.map((c) => [c.ptr, c.containerPtr])),
      run.containerPtr,
    );
    this.place = page.runs.indexOf(run);
    page.setRuns(page.runs.filter((r) => r.id !== run.id));
    page.markDirty();
    page.markNeedsGenerate();
  }

  revert(doc: EditorDocument): void {
    if (!this.removedRun || this.cachedPtrs.length === 0) return;
    const page = doc.page(this.pageIndex);
    const m = doc.module;
    const formMod = m as unknown as {
      FPDFFormObj_InsertObject?: (form: number, obj: number) => boolean;
    };
    // Re-insert every captured sub-object, the lowest first, so each index holds again.
    for (const { ptr, containerPtr, index } of this.cachedPtrs) {
      if (!ptr) continue;
      try {
        if (index >= 0) {
          m.FPDFPage_InsertObjectAtIndex(page.pagePtr, ptr, index);
        } else if (containerPtr && formMod.FPDFFormObj_InsertObject) {
          formMod.FPDFFormObj_InsertObject(containerPtr, ptr);
        } else {
          m.FPDFPage_InsertObject(page.pagePtr, ptr);
        }
      } catch {
        /* best-effort */
      }
    }
    // Re-attach the live instance so every field (mergedFrom*, paragraph*,
    // coverRectPtr, containerPtr) is restored exactly as before delete.
    if (!page.findRun(this.removedRun.id)) {
      const { runs } = page;
      page.setRuns([...runs.slice(0, this.place), this.removedRun, ...runs.slice(this.place)]);
    }
    page.markDirty();
    page.markNeedsGenerate();
  }

  revertedExactly(): boolean {
    return this.cachedPtrs.every(({ index }) => index >= 0);
  }
}
