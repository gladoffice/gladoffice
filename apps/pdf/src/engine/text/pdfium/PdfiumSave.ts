// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
import type { EditorDocument } from '@/engine/text/model/EditorDocument';
import { readCanonicalPdf } from '@/engine/pdfdoc/compact';
import { withoutDeleted } from '@/engine/pdfdoc/scrub';
import { closeXrefGaps } from '@/engine/pdfium/xref';

/** `FPDF_SaveAsCopy` flags. */
const FPDF_INCREMENTAL = 1;
const FPDF_REMOVE_SECURITY = 3;

interface SaveFlagsModule {
  FPDF_SaveAsCopy?: (doc: number, writer: number, flags: number) => boolean;
}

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

    if (options.incremental) return PdfiumSave.write(doc, FPDF_INCREMENTAL);
    const edited = new Map(
      doc.regeneratedPages().map((index) => {
        const page = doc.page(index).pagePtr;
        const marked = Array.from({ length: m.FPDFPage_CountObjects(page) }, (_, i) =>
          m.FPDFPageObj_GetMarkedContentID(m.FPDFPage_GetObject(page, i)),
        );
        return [m.EPDFDoc_GetPageObjectNumberByIndex(doc.docPtr, index), new Set(marked)];
      }),
    );
    const readable = () => readCanonicalPdf(PdfiumSave.write(doc, FPDF_REMOVE_SECURITY));
    return closeXrefGaps(
      withoutDeleted(
        PdfiumSave.write(doc),
        { pages: new Set(), info: new Set(), edited },
        readable,
      ),
    );
  }

  private static write(doc: EditorDocument, flags?: number): Uint8Array {
    const m = doc.module;
    const writerPtr = m.PDFiumExt_OpenFileWriter();
    try {
      // The writer the shim hands back is the FPDF_FILEWRITE the flagged
      // entry point expects, so incremental mode needs no extra plumbing.
      const withFlags = (m as unknown as SaveFlagsModule).FPDF_SaveAsCopy;
      if (flags && typeof withFlags === 'function') {
        withFlags(doc.docPtr, writerPtr, flags);
      } else {
        m.PDFiumExt_SaveAsCopy(doc.docPtr, writerPtr);
      }
      const size = m.PDFiumExt_GetFileWriterSize(writerPtr);
      const outBuf = m.pdfium.wasmExports.malloc(size);
      try {
        m.PDFiumExt_GetFileWriterData(writerPtr, outBuf, size);
        const view = new Uint8Array(size);
        const heap = new Uint8Array(
          (m.pdfium.wasmExports as unknown as { memory: WebAssembly.Memory }).memory.buffer,
          outBuf,
          size,
        );
        view.set(heap);
        return view;
      } finally {
        m.pdfium.wasmExports.free(outBuf);
      }
    } finally {
      m.PDFiumExt_CloseFileWriter(writerPtr);
    }
  }
}
