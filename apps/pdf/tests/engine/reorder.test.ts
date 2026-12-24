// SPDX-License-Identifier: Apache-2.0
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { addAttachment } from '@/engine/pdfium/attachments';
import { PdfDocument } from '@/engine/pdfium/document';
import { reorderPages } from '@/engine/pdfdoc/reorder';
import { RawPdf } from '@/engine/text/pdfdoc/raw';
import { fromLatin1, toLatin1 } from '@/engine/text/pdfdoc/bytes';
import { buildClassicPdf, buildXrefStreamPdf, streamBody } from './text/pdfFixtures';
import { getPdfium } from '@/engine/pdfium/module';
import { saveDocumentBytes } from './helpers/fixtures';

async function distinctPages(n: number): Promise<Uint8Array> {
  const m = await getPdfium();
  const doc = m.FPDF_CreateNewDocument();
  for (let i = 0; i < n; i++) m.FPDF_ClosePage(m.FPDFPage_New(doc, i, 100 * (i + 1), 500));
  const bytes = saveDocumentBytes(m, doc);
  m.FPDF_CloseDocument(doc);
  return bytes;
}

describe('reorderPages', () => {
  it('rewrites the page tree keeping the same page objects', async () => {
    const original = await distinctPages(3);
    const before = (await RawPdf.parse(original))!.pageNumbers();
    const out = await reorderPages(original, [2, 0, 1]);
    const after = (await RawPdf.parse(out))!.pageNumbers();
    expect(after).toEqual([before[2], before[0], before[1]]);
    const doc = await PdfDocument.open(out);
    expect(doc.allPageInfos().map((p) => Math.round(p.width))).toEqual([300, 100, 200]);
    doc.dispose();
    // Identity order returns the very same bytes.
    expect(await reorderPages(original, [0, 1, 2])).toBe(original);
    await expect(reorderPages(original, [0, 0, 1])).rejects.toThrow();
  });

  it('a file with a 20 MB attachment, reordered twice and saved, grows by the change only', async () => {
    const start = await PdfDocument.open(await distinctPages(3));
    addAttachment(start, 'data.bin', new Uint8Array(randomBytes(20_000_000)));
    const original = start.save();
    start.dispose();
    const once = await reorderPages(original, [2, 0, 1]);
    const twice = await reorderPages(once, [2, 0, 1]);
    const doc = await PdfDocument.open(twice);
    const saved = doc.save();
    expect(doc.allPageInfos().map((p) => Math.round(p.width))).toEqual([200, 300, 100]);
    doc.dispose();
    for (const bytes of [once, twice, saved])
      expect(bytes.length - original.length).toBeLessThan(2000);
  });

  // the attached file's pages have the numbers of this one's, and hang off another page tree
  const page = (parent: number, size: number) =>
    `<< /Type /Page /Parent ${parent} 0 R /MediaBox [0 0 ${size} ${size}] >>`;
  const attached = toLatin1(
    buildClassicPdf(
      [
        { num: 1, body: '<< /Type /Catalog /Pages 9 0 R >>' },
        { num: 3, body: page(9, 901) },
        { num: 4, body: page(9, 902) },
        { num: 5, body: page(9, 903) },
        { num: 8, body: streamBody('', 'BT ET') },
        { num: 9, body: '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>' },
      ],
      1,
    ),
  );
  const withAttached = (build: typeof buildClassicPdf, length = `${attached.length}`) =>
    build(
      [
        {
          num: 1,
          body: '<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles << /Names [(a.pdf) 10 0 R] >> >> >>',
        },
        { num: 2, body: '<< /Type /Pages /Kids [6 0 R] /Count 3 >>' },
        { num: 3, body: page(6, 100) },
        { num: 4, body: page(6, 200) },
        { num: 5, body: page(6, 300) },
        { num: 6, body: '<< /Type /Pages /Parent 2 0 R /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>' },
        { num: 10, body: '<< /Type /Filespec /F (a.pdf) /EF << /F 11 0 R >> >>' },
        {
          num: 11,
          body: `<< /Type /EmbeddedFile /Length ${length} >>\nstream\n${attached}\nendstream`,
        },
        { num: 12, body: `${attached.length}` },
      ],
      1,
    );
  const lost = (bytes: Uint8Array) =>
    fromLatin1(toLatin1(bytes).replace(/startxref\n\d+\n%%EOF$/, 'startxref\n7\n%%EOF'));
  it.each([
    ['a table', withAttached(buildClassicPdf)],
    ['a cross-reference stream', withAttached(buildXrefStreamPdf)],
    ['a startxref that points nowhere', lost(withAttached(buildClassicPdf))],
    [
      'a startxref that points nowhere and an indirect length',
      lost(withAttached(buildClassicPdf, '12 0 R')),
    ],
  ])(
    'a PDF attached uncompressed takes no page from a file with %s that is reordered or reversed',
    async (_, file) => {
      for (const order of [
        [1, 0, 2],
        [2, 1, 0],
      ]) {
        const doc = await PdfDocument.open(await reorderPages(file, order));
        const widths = doc.allPageInfos().map((p) => Math.round(p.width));
        doc.dispose();
        expect(widths).toEqual(order.map((i) => 100 * (i + 1)));
      }
    },
  );

  it('flattens a nested page tree and materialises inherited boxes', async () => {
    const pdf = buildClassicPdf(
      [
        { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
        { num: 2, body: '<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 3 /MediaBox [0 0 100 100] >>' },
        {
          num: 3,
          body: '<< /Type /Pages /Parent 2 0 R /Kids [4 0 R 5 0 R] /Count 2 /MediaBox [0 0 200 200] /Rotate 90 >>',
        },
        { num: 4, body: '<< /Type /Page /Parent 3 0 R >>' },
        { num: 5, body: '<< /Type /Page /Parent 3 0 R /MediaBox [0 0 300 300] >>' },
        { num: 6, body: '<< /Type /Page /Parent 2 0 R >>' },
      ],
      1,
    );
    const out = await reorderPages(pdf, [2, 1, 0]);
    const raw = (await RawPdf.parse(out))!;
    expect(raw.pageNumbers()).toEqual([6, 5, 4]);
    const p4 = raw.objectBody(4)!;
    expect(raw.dictRef(p4, 'Parent')).toBe(2);
    expect(raw.valueSpan(p4, 'MediaBox')?.text).toBe('[0 0 200 200]');
    expect(raw.valueSpan(p4, 'Rotate')?.text).toBe('90');
    const p5 = raw.objectBody(5)!;
    expect(raw.valueSpan(p5, 'MediaBox')?.text).toBe('[0 0 300 300]');
    const doc = await PdfDocument.open(out);
    expect(doc.pageCount).toBe(3);
    expect(Math.round(doc.pageInfo(0).width)).toBe(100);
    expect(Math.round(doc.pageInfo(1).width)).toBe(300);
    expect(doc.pageInfo(2).rotation).toBe(1);
    doc.dispose();
  });
});
