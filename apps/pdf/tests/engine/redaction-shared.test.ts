// SPDX-License-Identifier: Apache-2.0
// A redaction changes nothing on a page without a mark, whatever the pages share
// (docs/spec/editors/pdf.md, What redaction and Remove metadata take out).
import { expect, it } from 'vitest';
import './helpers/pdfium';
import { PdfDocument } from '@/engine/pdfium/document';
import { applyRedactions, markAreaRedaction, withOwnResources } from '@/engine/pdfium/redact';
import { renderPage } from '@/engine/pdfium/render';
import { encryptDocument } from '@/engine/pdfium/security';
import { buildClassicPdf, streamBody } from './text/pdfFixtures';

const TABLES: Record<string, string> = {
  Font: '/F1 10 0 R /F2 11 0 R',
  XObject: '/Fm 12 0 R /Fn 13 0 R /Im 14 0 R',
  Pattern: '/P1 15 0 R',
  ExtGState: '/G1 16 0 R',
  Shading: '/S1 17 0 R',
  // the second colour lies in the table itself, as a string that a protected PDF encrypts
  ColorSpace: '/C1 [/Indexed /DeviceRGB 1 (AAAzCB)]',
  Properties: '/M1 18 0 R',
};
const DRAWING = [
  'BT /F2 18 Tf 20 250 Td (Page) Tj ET /Fm Do q 60 0 0 60 200 200 cm /Im Do Q',
  'q /Pattern cs /P1 scn 20 20 60 60 re f Q q 1 0 0 1 100 20 cm 0 0 60 60 re W n /S1 sh Q',
  'q /G1 gs 0 0 1 rg 180 20 60 60 re f Q /OC /M1 BDC 0 1 0 rg 20 90 40 40 re f EMC',
  'q /C1 cs 1 sc 100 90 40 40 re f Q',
].join(' ');
const picture = streamBody(
  '/Type /XObject /Subtype /Image /Width 8 /Height 8 /ColorSpace /DeviceGray /BitsPerComponent 8',
  'abcdefghABCDEFGH'.repeat(4),
);

/** Two pages with one drawing; `shared` is what they have as one object, form 12 names its resources by `form`. */
function twoPages(shared: string, form: string): Uint8Array {
  const table = Object.entries(TABLES)
    .map(([key, entries]) => `/${key} ${key === shared ? '30 0 R' : `<< ${entries} >>`}`)
    .join(' ');
  const contents = (own: number) =>
    ({ Contents: '20 0 R', 'Contents array': '32 0 R' })[shared] ?? `${own} 0 R`;
  const page = (num: number, own: number) => ({
    num,
    body: `<< /Type /Page /Parent 2 0 R /Contents ${contents(own)} ${shared === 'inherited' ? '' : '/Resources 31 0 R'} ${shared === 'Annots' ? '/Annots 33 0 R' : ''} >>`,
  });
  const drawn = (dict: string, data: string) =>
    streamBody(`/Type /XObject /Subtype /Form /BBox [0 0 300 300] ${dict}`, data);
  return buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
      {
        num: 2,
        body: '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /MediaBox [0 0 300 300] /Resources 31 0 R >>',
      },
      page(3, 20),
      page(4, 22),
      { num: 10, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' },
      { num: 11, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>' },
      {
        num: 12,
        body: drawn(
          form,
          'BT /F1 14 Tf 20 150 Td (Outer) Tj ET /Fn Do q 40 0 0 40 200 140 cm /Im Do Q',
        ),
      },
      { num: 13, body: drawn('', 'BT /F1 14 Tf 120 150 Td (Inner) Tj ET') },
      { num: 14, body: picture },
      {
        num: 15,
        body: streamBody(
          '/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 9 9] /XStep 9 /YStep 9 /Resources << >>',
          '1 0 0 rg 0 0 5 5 re f',
        ),
      },
      { num: 16, body: '<< /Type /ExtGState /ca 0.5 >>' },
      {
        num: 17,
        body: '<< /ShadingType 2 /ColorSpace /DeviceRGB /Coords [0 0 60 0] /Function << /FunctionType 2 /Domain [0 1] /C0 [1 0 0] /C1 [0 0 1] /N 1 >> >>',
      },
      { num: 18, body: '<< /Type /OCG /Name (Layer) >>' },
      { num: 20, body: streamBody('', DRAWING) },
      { num: 21, body: streamBody('', '0 g 250 250 20 20 re f') },
      { num: 22, body: streamBody('', DRAWING) },
      { num: 30, body: `<< ${TABLES[shared] ?? ''} >>` },
      { num: 31, body: `<< ${table} >>` },
      { num: 32, body: '[20 0 R 21 0 R]' },
      { num: 33, body: '[]' },
    ],
    1,
  );
}

const pixels = (doc: PdfDocument, page: number) =>
  Buffer.from(renderPage(doc, page, { scale: 1 }).data).toString('latin1');

const TEXT = { left: 15, bottom: 145, right: 60, top: 165 };

it.each([
  ...[...Object.keys(TABLES), 'inherited', 'Contents', 'Contents array', 'Annots'].map((shared) => [
    shared,
    '',
  ]),
  ['ColorSpace', 'owner'],
] as const)(
  'a redaction changes nothing on another page: shared %s%s',
  async (shared, password) => {
    for (const form of ['', '/Resources 31 0 R'])
      for (const mark of [TEXT, { left: 0, bottom: 0, right: 100, top: 300 }]) {
        let doc = await PdfDocument.open(twoPages(shared, form));
        const before = pixels(doc, 1);
        if (password) encryptDocument(doc, { userPassword: 'user', ownerPassword: password });
        markAreaRedaction(doc, 0, mark);
        const marked = doc.save();
        doc.dispose();
        doc = await withOwnResources(await PdfDocument.open(marked, password), password);
        const first = pixels(doc, 0);
        expect(applyRedactions(doc)).toBe(1);
        const saved = doc.save();
        doc.dispose();
        doc = await PdfDocument.open(saved, password);
        expect(pixels(doc, 1) === before).toBe(true);
        expect(pixels(doc, 0) === first).toBe(false);
        doc.dispose();
      }
  },
);
