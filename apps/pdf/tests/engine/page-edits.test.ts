// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import './helpers/pdfium';
import { buildClassicPdf } from './text/pdfFixtures';
import { applyPdfOps } from '@/headless/apply';
import { setCjkFontSource, setFallbackFontSource } from '@/engine/text/config';
import { PdfDocument } from '@/engine/pdfium/document';
import { readBookmarks } from '@/engine/pdfium/bookmarks';
import { readLinks } from '@/engine/pdfium/links';
import { toLatin1 } from '@/engine/text/pdfdoc/bytes';
import { pdfPagePixels } from '@/headless/convert';

const source = buildClassicPdf(
  [
    '<< /Type /Catalog /Pages 2 0 R /StructTreeRoot 5 0 R /Outlines 9 0 R /Dests << /there [4 0 R /FitV 80] >> >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /MediaBox [0 0 300 300] >>',
    '<< /Type /Page /Parent 2 0 R /StructParents 0 >>',
    '<< /Type /Page /Parent 2 0 R /StructParents 1 /Annots [13 0 R 14 0 R 15 0 R] >>',
    '<< /Type /StructTreeRoot /K [6 0 R 8 0 R] /ParentTree << /Nums [0 [7 0 R 8 0 R] 1 [8 0 R]] >> >>',
    '<< /Type /StructElem /S /Table /P 5 0 R /Pg 3 0 R /K 7 0 R >>',
    '<< /Type /StructElem /S /TD /P 6 0 R /K 0 >>',
    '<< /Type /StructElem /S /P /P 5 0 R /Pg 3 0 R /K [1 << /Type /MCR /Pg 4 0 R /MCID 0 >>] >>',
    '<< /Type /Outlines /First 10 0 R /Last 12 0 R /Count 3 >>',
    '<< /Title (Heading) /Parent 9 0 R /Dest [3 0 R /XYZ null 280 1] /Next 12 0 R /First 11 0 R /Last 11 0 R /Count 1 >>',
    '<< /Title (Child) /Parent 10 0 R /Dest [4 0 R /FitH 200] >>',
    '<< /Title (Gone) /Parent 9 0 R /Prev 10 0 R /A << /S /GoTo /D [3 0 R /Fit] >> >>',
    '<< /Subtype /Link /Rect [0 0 30 30] /Dest [3 0 R /FitR 20 40 60 80] >>',
    '<< /Subtype /Link /Rect [40 0 70 30] /A << /S /GoTo /D [4 0 R /XYZ 40 null 2] >> >>',
    '<< /Subtype /Link /Rect [80 0 110 30] /A << /S /GoTo /D [3 0 R /Fit] >> >>',
  ].map((body, i) => ({ num: i + 1, body })),
  1,
);
const env = { readFile: readFileSync };
async function apply(op: unknown) {
  const result = await applyPdfOps(source, [op], env);
  if (!result.ok) throw Error(result.failure.error);
  return result.bytes!;
}
const stamp = {
  op: 'pdf_stamp_add',
  page: 1,
  rect: { left: 50, bottom: 100, right: 250, top: 200 },
};
setFallbackFontSource({ bytes: new Uint8Array(readFileSync('assets/fonts/NotoSans-Regular.ttf')) });
setCjkFontSource({
  bytes: new Uint8Array(readFileSync('tests/fixtures/fonts/NotoSansSC-Test.ttf')),
});
it('a stamp draws Chinese inside its frame', async () => {
  const saved = await apply({ ...stamp, text: '中文' });
  await pdfPagePixels(saved, 72, ({ pageIndex, rgba, width }) => {
    if (pageIndex) return;
    let ink = 0;
    for (let y = 110; y < 190; y++)
      for (let x = 60; x < 240; x++) if (rgba[(y * width + x) * 4 + 1]! < 150) ink++;
    expect(ink).toBeGreaterThan(100);
  });
});
it('a stamp refuses a character without a font', async () => {
  await expect(apply({ ...stamp, text: '\u{10ffff}' })).rejects.toThrow(/characters/);
});
const del = { op: 'pdf_pages_delete', pages: [1] };
it('delete prunes the tag tree and ParentTree but keeps content on surviving pages', async () => {
  const pdf = toLatin1(await apply(del));
  expect(pdf).not.toContain('/Table');
  expect(pdf).toContain('/Nums [1 [8 0 R]]');
  expect(pdf).toContain('/K [<</MCID 0 /Pg 4 0 R /Type /MCR>>]');
  expect(pdf).not.toContain('/Pg null');
});
it('resize scales destinations on their target page', async () => {
  const pdf = toLatin1(await apply({ op: 'pdf_pages_resize', paper: { width: 150, height: 150 } }));
  for (const target of [
    '/XYZ null 140 1',
    '/FitH 100',
    '/FitV 40',
    '/FitR 10 20 30 40',
    '/XYZ 20 null 2',
  ])
    expect(pdf).toContain(target);
});
it('a place set after a resize in the same batch is not scaled again', async () => {
  const resize = { op: 'pdf_pages_resize', paper: { width: 150, height: 150 } };
  const set = { op: 'pdf_bookmarks_set', items: [{ title: 'New', page: 2, level: 1 }] };
  const places = [];
  for (const batches of [[[resize, set]], [[resize], [set]]]) {
    let bytes: Uint8Array = source;
    for (const ops of batches) {
      const result = await applyPdfOps(bytes, ops, env);
      if (!result.ok) throw Error(result.failure.error);
      bytes = result.bytes!;
    }
    const doc = await PdfDocument.open(bytes);
    places.push(readBookmarks(doc));
    doc.dispose();
  }
  expect(places[0]).toEqual(places[1]);
  expect(places[0]).toMatchObject([{ title: 'New', pageIndex: 1 }]);
});
it('delete removes dead bookmarks and disables links but keeps headings over surviving children', async () => {
  const doc = await PdfDocument.open(await apply(del));
  try {
    expect(readBookmarks(doc)).toEqual([
      {
        title: 'Heading',
        pageIndex: null,
        children: [{ title: 'Child', pageIndex: 0, y: 200, children: [] }],
      },
    ]);
    expect(readLinks(doc, 0).map((l) => l.pageIndex)).toEqual([undefined, 0, undefined]);
  } finally {
    doc.dispose();
  }
});
