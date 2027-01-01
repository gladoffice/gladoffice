// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
// Modified by GladOffice.
import type { EditorDocument } from '@/engine/text/model/EditorDocument';
import type { Page } from '@/engine/text/model/Page';
import type { TextRun } from '@/engine/text/model/TextRun';
import { collectMemberPtrs } from '@/engine/text/commands/editTextHelpers';

/** Pushes `TextRun` mutations into PDFium. */
export class PdfiumTextWriter {
  static commitRunFill(doc: EditorDocument, page: Page, run: TextRun): void {
    const m = doc.module;
    // Recolour EVERY sub-object.
    const ptrs = collectMemberPtrs(run);
    if (ptrs.every((p) => !p)) return;
    const seen = new Set<number>();
    for (const ptr of ptrs) {
      if (!ptr || seen.has(ptr)) continue;
      seen.add(ptr);
      try {
        m.FPDFPageObj_SetFillColor(ptr, run.fill.r, run.fill.g, run.fill.b, run.fill.a);
      } catch {
        /* best-effort - stale ptrs silently skipped */
      }
    }
    page.markNeedsGenerate();
  }
}
