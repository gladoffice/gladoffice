// SPDX-License-Identifier: Apache-2.0
// The words that a redaction finds under a mark, and those it writes on the picture of a page
// (docs/spec/editors/pdf.md, What redaction and Remove metadata take out).
import { expect, it } from 'vitest';
import './helpers/pdfium';
import { addInvisibleText } from '@/engine/ocr/textLayer';
import { PdfDocument } from '@/engine/pdfium/document';
import { applyRedactions, markAreaRedaction, redactedText } from '@/engine/pdfium/redact';
import { extractPageText } from '@/engine/pdfium/text';
import { buildClassicPdf, streamBody } from './text/pdfFixtures';

const PHOTO = 'q 60 0 0 60 100 100 cm /Im Do Q';
const MARK = { left: 108, bottom: 118, right: 190, top: 142 };
const words = (x: number, text: string) => `BT /F1 12 Tf ${x} 125 Td (${text}) Tj ET`;

/** A page with a photo at 100, 100 to draw, and `form` as /Fm. */
function sheet(content: string, form = ''): Uint8Array {
  const fonts = '/Font << /F1 6 0 R >>';
  return buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 300 300] >>' },
      {
        num: 3,
        body: `<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << ${fonts} /XObject << /Im 5 0 R /Fm 7 0 R >> >> >>`,
      },
      { num: 4, body: streamBody('', content) },
      {
        num: 5,
        body: streamBody(
          '/Type /XObject /Subtype /Image /Width 8 /Height 8 /ColorSpace /DeviceGray /BitsPerComponent 8',
          'P'.repeat(64),
        ),
      },
      { num: 6, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' },
      {
        num: 7,
        body: streamBody(
          `/Type /XObject /Subtype /Form /BBox [0 0 300 300] /Resources << ${fonts} >>`,
          form,
        ),
      },
    ],
    1,
  );
}

/** What the page says once `mark` is applied, what stood under it, and the pages made pictures. */
async function redacted(bytes: Uint8Array, mark = MARK) {
  const doc = await PdfDocument.open(bytes);
  markAreaRedaction(doc, 0, mark);
  const under = [...redactedText(doc)];
  const { pictures } = await applyRedactions(doc);
  const saved = await PdfDocument.open(doc.save());
  doc.dispose();
  const left = extractPageText(saved, 0).trim();
  saved.dispose();
  return { under, left, pictures };
}

// PDFium gives all of an /ActualText the place of the first text it stands for
const SPAN = `/Span << /ActualText (Mister Smith) >> BDC ${words(20, 'Mister')} ${words(110, 'Smith')} EMC`;

it.each([
  ['in place', SPAN, '', []],
  ['on a photo', `${PHOTO} ${SPAN}`, '', [0]],
  ['in a form', '/Fm Do', SPAN, [0]],
])(
  'of a replacement text for two texts, only the word outside the mark stays: %s',
  async (_, content, form, pictures) => {
    expect(await redacted(sheet(content, form))).toEqual({
      under: ['Smith'],
      left: 'Mister',
      pictures,
    });
  },
);

it.each([
  ['Mister', 'Smith', 'Public'],
  ['合同编号', '王小明', '公开内容'],
  ['Договор', 'Иванов', 'Публично'],
])(
  'a scan with a layer of recognized text keeps the words outside every mark: %s',
  async (...said) => {
    const scan = await PdfDocument.open(sheet('q 300 0 0 300 0 0 cm /Im Do Q'));
    const layer = said.map((text, i) => {
      const x0 = 20 + i * 90;
      return { text, x0, x1: x0 + 60, y0: 150, y1: 165, confidence: 100 };
    });
    addInvisibleText(scan, 0, layer, { width: 300, height: 300 });
    const bytes = scan.save();
    scan.dispose();
    const { under, left, pictures } = await redacted(bytes, { ...MARK, right: 175, bottom: 130 });
    expect(pictures).toEqual([0]);
    expect(under).toEqual([said[1]]);
    expect(left.split(/\s+/)).toEqual([said[0], said[2]]);
  },
);
