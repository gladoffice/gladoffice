// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import { ANNOT, updateAnnotation } from '@/engine/pdfium/annots';
import { createField, FIELD, updateField } from '@/engine/pdfium/forms';
import { writeAnnotRect } from '@/engine/pdfium/links';
import { readF32, readI32, withAlloc, withUtf16 } from '@/engine/pdfium/memory';
import { makeFixture } from './helpers/fixtures';

async function reopen(doc: PdfDocument): Promise<PdfDocument> {
  const bytes = doc.save();
  doc.dispose();
  return PdfDocument.open(bytes);
}

/** The first annotation's /DA on page 1; `clear` empties it first, so PDFium reports none. */
function firstDefaultAppearance(doc: PdfDocument, clear = false) {
  const annot = doc.m.FPDFPage_GetAnnot(doc.page(0), 0);
  try {
    const m = doc.m;
    if (clear) withUtf16(m, '', (ptr) => m.FPDFAnnot_SetStringValue(annot, 'DA', ptr));
    return withAlloc(m, 20, (p) =>
      m.EPDFAnnot_GetDefaultAppearance(annot, p, p + 4, p + 8, p + 12, p + 16)
        ? {
            size: readF32(m, p + 4),
            r: readI32(m, p + 8),
            g: readI32(m, p + 12),
            b: readI32(m, p + 16),
          }
        : null,
    );
  } finally {
    doc.m.FPDFPage_CloseAnnot(annot);
  }
}

describe('a text colour change without a /DA', () => {
  it('gives a free-text annotation 12 pt after reopening', async () => {
    let doc = await PdfDocument.open(await makeFixture('blank'));
    // a free-text annotation with no /DA key at all
    const annot = doc.m.FPDFPage_CreateAnnot(doc.page(0), ANNOT.FREETEXT);
    writeAnnotRect(doc, annot, { left: 72, bottom: 500, right: 300, top: 540 });
    doc.m.FPDFPage_CloseAnnot(annot);
    expect(firstDefaultAppearance(doc)).toBeNull();
    updateAnnotation(doc, 0, 0, { textColor: { r: 0, g: 0, b: 200 } });
    doc = await reopen(doc);
    expect(firstDefaultAppearance(doc)).toMatchObject({ size: 12, r: 0, g: 0, b: 200 });
    doc.dispose();
  });

  it('gives a form field 0 pt (auto size) after reopening', async () => {
    let doc = await PdfDocument.open(await makeFixture('blank'));
    createField(doc, 0, {
      type: FIELD.TEXTFIELD,
      rect: { left: 72, bottom: 700, right: 300, top: 724 },
      name: 'name',
    });
    expect(firstDefaultAppearance(doc, true)).toBeNull();
    updateField(doc, 0, 0, { textColor: { r: 200, g: 0, b: 0 } });
    doc = await reopen(doc);
    expect(firstDefaultAppearance(doc)).toMatchObject({ size: 0, r: 200, g: 0, b: 0 });
    doc.dispose();
  });
});
