// SPDX-License-Identifier: Apache-2.0
import type { WrappedPdfiumModule } from '@embedpdf/pdfium';
import { readF32, withAlloc, withUtf16 } from '@/engine/pdfium/memory';
import type { TextRun } from '@/engine/text/model/TextRun';
import type { DrawnLetter } from '@/engine/text/pdfium/lineWords';

/** The letter spacing (`Tc`) the file sets for an object, in points on the page. */
export type SpacingOf = (run: TextRun, letters: DrawnLetter[]) => number;

type Forms = WrappedPdfiumModule & {
  FPDFFormObj_GetObject: (form: number, index: number) => number;
};

const SAME_WIDTH_PT = 0.01;

/**
 * PDFium tells the letter spacing nowhere, but a text set into an object keeps it: written twice, a
 * letter takes its advance and the spacing more. That is done on a second copy of the page, loaded
 * on first use, so that the page itself stays as it is. 0 where it cannot be told.
 */
export function letterSpacings(m: WrappedPdfiumModule, docPtr: number, pageIndex: number) {
  let copy = 0;
  const known = new Map<number, number>();
  const width = (object: number): number =>
    withAlloc(m, 16, (box) =>
      m.FPDFPageObj_GetBounds(object, box, box + 4, box + 8, box + 12)
        ? readF32(m, box + 8) - readF32(m, box)
        : 0,
    );
  const read: SpacingOf = (run, letters) => {
    copy ||= m.FPDF_LoadPage(docPtr, pageIndex);
    // the id of a run holds the way to its object, through the forms
    const [first, ...path] = run.id.split('-t')[1]!.split('-').map(Number);
    const object = path.reduce(
      (form, i) => form && (m as Forms).FPDFFormObj_GetObject(form, i),
      copy && m.FPDFPage_GetObject(copy, first!),
    );
    const letter = letters.find(({ text }) => text.trim());
    if (!object || !letter) return 0;
    const own = width(object);
    const widthOf = (text: string) =>
      withUtf16(m, text, (ptr) => m.FPDFText_SetText(object, ptr)) ? width(object) : 0;
    const one = widthOf(letter.text);
    // the font writes this letter with another glyph, or the page is no longer that of the file
    if (!one || (letters.length === 1 && Math.abs(one - own) > SAME_WIDTH_PT)) return 0;
    const scale = run.bounds.width / own;
    return (widthOf(letter.text.repeat(2)) - one) * scale - (letter.right - letter.x);
  };
  return {
    of: ((run, letters) => {
      const spacing = known.get(run.pdfiumObjPtr) ?? read(run, letters);
      known.set(run.pdfiumObjPtr, spacing);
      return spacing;
    }) as SpacingOf,
    close: () => {
      if (copy) m.FPDF_ClosePage(copy);
    },
  };
}
