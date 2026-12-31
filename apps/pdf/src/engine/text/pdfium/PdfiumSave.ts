// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
import type { EditorDocument } from '@/engine/text/model/EditorDocument';
import { needsReadable, type RawSave } from '@/engine/pdfdoc/finish-save';
import { tagText } from '@/engine/text/pdfium/tagText';
import type { Scrub } from '@/engine/pdfdoc/scrub';
import { FULL, INCREMENTAL, WITHOUT_SECURITY, writeDocument } from '@/engine/pdfium/write';

/** Write the current edited document; `finishSave` completes it. */
export class PdfiumSave {
  static raw(doc: EditorDocument, incremental: boolean): RawSave {
    const m = doc.module;
    const textTags = incremental ? [] : tagText(doc);
    const failedPages: number[] = [];
    for (const page of doc.loadedPages()) {
      try {
        // Always force a flush before save.
        if (page.dirty) page.markNeedsGenerate();
        page.flushGenerate(m);
        page.clearDirty();
      } catch {
        failedPages.push(page.index + 1);
      }
    }
    if (failedPages.length > 0) {
      // A swallowed flush failure would serialize the page's stale
      // pre-edit content while the UI reports a successful save.
      throw new Error(
        `Could not apply edits on page${failedPages.length > 1 ? 's' : ''} ` +
          `${failedPages.join(', ')}; save aborted so no edits are silently lost.`,
      );
    }

    const scrub: Scrub = { pages: new Set(), info: new Set() };
    if (incremental) return { bytes: PdfiumSave.write(doc, INCREMENTAL), appendedAt: 0, scrub };
    scrub.edited = new Map(
      doc.regeneratedPages().map((index) => {
        const page = doc.page(index).pagePtr;
        const marked = Array.from({ length: m.FPDFPage_CountObjects(page) }, (_, i) =>
          m.FPDFPageObj_GetMarkedContentID(m.FPDFPage_GetObject(page, i)),
        );
        return [m.EPDFDoc_GetPageObjectNumberByIndex(doc.docPtr, index), new Set(marked)];
      }),
    );
    const bytes = PdfiumSave.write(doc, FULL);
    if (!needsReadable(bytes, scrub)) return { bytes, scrub, textTags };
    return { bytes, scrub, textTags, readable: PdfiumSave.write(doc, WITHOUT_SECURITY) };
  }

  private static write(doc: EditorDocument, flags: number): Uint8Array {
    return writeDocument(doc.module, doc.docPtr, flags, doc.hostDocument?.sourceLength);
  }
}
