// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
import type { EditorDocument } from '@/engine/text/model/EditorDocument';
import { readCanonicalPdf } from '@/engine/pdfdoc/compact';
import { withoutDeleted } from '@/engine/pdfdoc/scrub';
import { FULL, INCREMENTAL, WITHOUT_SECURITY, writeDocument } from '@/engine/pdfium/write';
import { closeXrefGaps } from '@/engine/pdfium/xref';

interface SerializeOptions {
  // Append a revision instead of rewriting: the only way a signature stays
  // verifiable for the revision it signed.
  incremental?: boolean;
}

/** Serialise the current edited document back to a `Uint8Array`. */
export class PdfiumSave {
  static serialize(doc: EditorDocument, options: SerializeOptions = {}): Uint8Array {
    const m = doc.module;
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

    if (options.incremental) return PdfiumSave.write(doc, INCREMENTAL).slice();
    const edited = new Map(
      doc.regeneratedPages().map((index) => {
        const page = doc.page(index).pagePtr;
        const marked = Array.from({ length: m.FPDFPage_CountObjects(page) }, (_, i) =>
          m.FPDFPageObj_GetMarkedContentID(m.FPDFPage_GetObject(page, i)),
        );
        return [m.EPDFDoc_GetPageObjectNumberByIndex(doc.docPtr, index), new Set(marked)];
      }),
    );
    const readable = () => readCanonicalPdf(PdfiumSave.write(doc, WITHOUT_SECURITY));
    return closeXrefGaps(
      withoutDeleted(
        PdfiumSave.write(doc, FULL),
        { pages: new Set(), info: new Set(), edited },
        readable,
      ),
    );
  }

  private static write(doc: EditorDocument, flags: number): Uint8Array {
    return writeDocument(doc.module, doc.docPtr, flags, doc.hostDocument?.sourceLength);
  }
}
