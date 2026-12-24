// SPDX-License-Identifier: Apache-2.0
// What a filled field shows (docs/spec/editors/pdf.md, Text in any script; pdf-form-filling.md).
import { expect, it } from 'vitest';
import './helpers/pdfium';
import { PdfDocument } from '@/engine/pdfium/document';
import { allFields, setFieldValue } from '@/engine/pdfium/forms';
import { readUtf16 } from '@/engine/pdfium/memory';
import { buildClassicPdf } from './text/pdfFixtures';

const widget = (rect: string, more: string) =>
  `<< /Type /Annot /Subtype /Widget /F 4 /Rect [${rect}] /MK << /BC [0 0 0] >> ${more} >>`;

/** Two pages; the field Name is on both, as a form that repeats the tenant's name. */
function form(fields: string[] = []): Uint8Array {
  const numbers = fields.map((_, i) => `${30 + i} 0 R`).join(' ');
  return buildClassicPdf(
    [
      {
        num: 1,
        body: `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [20 0 R ${numbers}] /DA (/Helv 0 Tf 0 g) /DR << /Font << /Helv 9 0 R >> >> >> >>`,
      },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>' },
      {
        num: 3,
        body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Annots [21 0 R ${numbers}] >>`,
      },
      { num: 4, body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Annots [22 0 R] >>' },
      {
        num: 9,
        body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      },
      { num: 20, body: '<< /FT /Tx /T (Name) /DA (/Helv 12 Tf 0 g) /Kids [21 0 R 22 0 R] >>' },
      { num: 21, body: widget('50 740 300 760', '/Parent 20 0 R') },
      { num: 22, body: widget('50 640 300 660', '/Parent 20 0 R') },
      ...fields.map((body, i) => ({ num: 30 + i, body })),
    ],
    1,
  );
}

function appearance(doc: PdfDocument, page: number, index: number): string {
  const { m } = doc;
  const annot = m.FPDFPage_GetAnnot(doc.page(page), index);
  try {
    return readUtf16(m, (buf, len) => m.FPDFAnnot_GetAP(annot, 0, buf, len));
  } finally {
    m.FPDFPage_CloseAnnot(annot);
  }
}

it('a field shown on two pages shows the typed value on both', async () => {
  const doc = await PdfDocument.open(form());
  // the pages are open and drawn before anything is typed
  expect(allFields(doc).map((f) => f.field.name)).toEqual(['Name', 'Name']);
  setFieldValue(doc, 0, 0, 'Jane Doe');
  expect([appearance(doc, 0, 0), appearance(doc, 1, 0)]).toEqual([
    expect.stringContaining('(Jane Doe)'),
    expect.stringContaining('(Jane Doe)'),
  ]);
  doc.dispose();
});
