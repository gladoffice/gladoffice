// SPDX-License-Identifier: Apache-2.0
/**
 * One decoration of a document: its marks are drawn on a sheet of their own and put into the file
 * beside what the pages have (docs/spec/editors/pdf.md, Marks on many pages). PDFium looks through
 * the whole document each time it writes a page's content, so on the pages themselves the time grows
 * with the square of their number.
 */
import { addMarks, cutMarks } from '../pdfdoc/page-marks';
import { get, readCanonicalPdf, type EditablePdf } from '../pdfdoc/compact';
import { finishSave } from '../pdfdoc/finish-save';
import { addBatesNumbers, type BatesOptions } from './bates';
import { MarkSheet, removeDecorationGroup, type MarkTarget } from './decoration-groups';
import {
  addBackground,
  addHeaderFooter,
  addPageNumbers,
  addWatermark,
  type BackgroundSpec,
  type HeaderFooterSpec,
  type PageNumberSpec,
  type WatermarkSpec,
} from './decorations';
import type { PdfDocument } from './document';
import { countSignatures } from './signatures';

export type DecorationEdit =
  | { kind: 'watermark'; spec: WatermarkSpec }
  | { kind: 'headerFooter'; spec: HeaderFooterSpec }
  | { kind: 'pageNumbers'; spec: PageNumberSpec }
  | { kind: 'bates'; spec: BatesOptions }
  | { kind: 'background'; spec: BackgroundSpec }
  | { kind: 'remove'; groupId: string };

/** Has PDFium do `edit` on the pages of `doc`, or draw it on the target's sheet. */
async function draw(doc: PdfDocument, edit: DecorationEdit, to: MarkTarget): Promise<boolean> {
  switch (edit.kind) {
    case 'watermark':
      await addWatermark(doc, edit.spec, to);
      break;
    case 'headerFooter':
      await addHeaderFooter(doc, edit.spec, false, to);
      break;
    case 'pageNumbers':
      await addPageNumbers(doc, edit.spec, to);
      break;
    case 'bates':
      await addBatesNumbers(doc, edit.spec, to);
      break;
    case 'background':
      addBackground(doc, edit.spec, to);
      break;
    case 'remove':
      return removeDecorationGroup(doc, edit.groupId, to.progress) > 0;
  }
  return true;
}

/**
 * The finished file with `edit` done, or null when it has no such decoration to remove. `doc` is
 * for nothing but closing after it. A signed file, which may only be added to, and a protected one,
 * whose contents are encrypted, are left to PDFium.
 */
export async function decorate(
  doc: PdfDocument,
  edit: DecorationEdit,
  progress?: () => void,
): Promise<Uint8Array | null> {
  const signed = countSignatures(doc) > 0;
  const raw = signed ? null : doc.rawSave();
  const pages = Array.from({ length: doc.pageCount }, (_, index) =>
    doc.m.EPDFDoc_GetPageObjectNumberByIndex(doc.handle, index),
  );
  if (raw && !get(readCanonicalPdf(raw.bytes).trailer, 'Encrypt') && pages.every((n) => n > 0)) {
    const finish = (change: (pdf: EditablePdf) => void) => finishSave({ ...raw, change });
    if (edit.kind === 'remove') {
      let removed = false;
      const bytes = finish((pdf) => (removed = cutMarks(pdf, new Set(pages), edit.groupId)));
      if (removed) return bytes;
    } else {
      const sheet = await MarkSheet.for(edit.spec.pages.length);
      try {
        await draw(doc, edit, { sheet, progress });
        const drawn = sheet.finish();
        const atBack =
          edit.kind === 'background' || (edit.kind === 'watermark' && edit.spec.behind);
        return finish((pdf) => addMarks(pdf, drawn, pages, sheet.pages, !!atBack));
      } finally {
        sheet.doc.dispose();
      }
    }
  }
  if (!(await draw(doc, edit, { progress }))) return null;
  return finishSave(doc.rawSave({ incremental: signed }));
}
