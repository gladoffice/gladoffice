// SPDX-License-Identifier: Apache-2.0
/**
 * One decoration of a document: its marks are drawn on a sheet of their own and put into the file
 * beside what the pages have (docs/spec/editors/pdf.md, Marks on many pages). PDFium looks through
 * the whole document each time it writes a page's content, so on the pages themselves the time grows
 * with the square of their number.
 */
import { addMarks, cutMarks, isClosed } from '../pdfdoc/page-marks';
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
 * whose contents are encrypted, are left to PDFium, and so is a page whose content would change
 * what is drawn after it.
 */
export async function decorate(
  doc: PdfDocument,
  edit: DecorationEdit,
  progress?: () => void,
): Promise<Uint8Array | null> {
  const signed = countSignatures(doc) > 0;
  let raw = signed ? null : doc.rawSave();
  const file = raw && readCanonicalPdf(raw.bytes);
  const pages = Array.from({ length: doc.pageCount }, (_, index) =>
    doc.m.EPDFDoc_GetPageObjectNumberByIndex(doc.handle, index),
  );
  if (raw && file && !get(file.trailer, 'Encrypt') && pages.every((n) => n > 0)) {
    if (edit.kind === 'remove') {
      let removed = false;
      const change = (pdf: EditablePdf) =>
        void (removed = cutMarks(pdf, new Set(pages), edit.groupId));
      const bytes = finishSave({ ...raw, scrub: { ...raw.scrub, undrawn: true }, change });
      if (removed) return bytes;
    } else {
      const atBack = edit.kind === 'background' || (edit.kind === 'watermark' && edit.spec.behind);
      const closed = (index: number) => isClosed(file, file.object(pages[index]!).value);
      const open = new Set(atBack ? [] : edit.spec.pages.filter((index) => !closed(index)));
      const groupId = crypto.randomUUID();
      if (open.size) {
        await draw(doc, edit, { groupId, takes: (index) => open.has(index), progress });
        raw = doc.rawSave();
      }
      const sheet = await MarkSheet.for(edit.spec.pages.length);
      try {
        await draw(doc, edit, { groupId, sheet, takes: (index) => !open.has(index), progress });
        const drawn = sheet.finish();
        const change = (pdf: EditablePdf) => addMarks(pdf, drawn, pages, sheet.pages, !!atBack);
        return finishSave({ ...raw, change });
      } finally {
        sheet.doc.dispose();
      }
    }
  }
  if (!(await draw(doc, edit, { progress }))) return null;
  return finishSave(doc.rawSave({ incremental: signed }));
}
