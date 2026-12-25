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

  const sound = (build: typeof buildClassicPdf, kids = '[3 0 R 4 0 R 5 0 R]') =>
    toLatin1(
      build(
        [
          { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
          { num: 2, body: `<< /Type /Pages /Kids ${kids} /Count 3 >>` },
          { num: 6, body: '[3 0 R 4 0 R 5 0 R]' },
          ...[3, 4, 5].map((num) => ({ num, body: page(2, (num - 2) * 100) })),
        ],
        1,
      ),
    );
  /** A revision that lists only page 4, or calls it free. */
  const update = (prev: (own: number, old: string) => string, free = false) => {
    const base = sound(buildClassicPdf);
    const added = free ? '\n' : `\n4 0 obj\n${page(2, 200)}\nendobj\n`;
    const own = base.length + added.length;
    const row = free
      ? '0000000000 00001 f'
      : `${String(base.length + 1).padStart(10, '0')} 00000 n`;
    const old = /startxref\n(\d+)/.exec(base)![1]!;
    return `${base}${added}xref\n4 1\n${row} \ntrailer\n<< /Size 6 /Root 1 0 R ${prev(own, old)} >>\nstartxref\n${own}\n%%EOF\n`;
  };
  const wrongStart = (file: string, start: number) =>
    file.replace(/startxref\n(\d+)/, (_, at) => `startxref\n${start && Number(at) + start}`);
  const junk = 'HTTP/1.1 200 OK\r\n\r\n';
  it.each([
    ['an update without /Prev', update(() => '')],
    ['a /Prev that names its own section', update((own) => `/Prev ${own}`)],
    ['a freed page still in /Kids', update((_, old) => `/Prev ${old}`, true)],
    ['/Kids that is a reference', sound(buildClassicPdf, '6 0 R')],
    ['/Encrypt null', sound(buildClassicPdf).replace('/Root 1 0 R', '$& /Encrypt null')],
    ['startxref 0', wrongStart(sound(buildClassicPdf), 0)],
    ['a startxref past the table', wrongStart(sound(buildClassicPdf), 5)],
    ['a startxref past the stream', wrongStart(sound(buildXrefStreamPdf), 5)],
    ['no startxref', sound(buildClassicPdf).replace(/startxref[^]*$/, '')],
    ['junk before the header', junk + sound(buildClassicPdf)],
    ['junk before the header, and a stream', junk + sound(buildXrefStreamPdf)],
  ])('a file with %s is reordered twice, and its newest section is sound', async (_, file) => {
    let bytes = fromLatin1(file);
    for (const widths of [
      [300, 200, 100],
      [100, 200, 300],
    ]) {
      bytes = await reorderPages(bytes, [2, 1, 0]);
      const doc = await PdfDocument.open(bytes);
      expect(doc.allPageInfos().map((p) => Math.round(p.width))).toEqual(widths);
      doc.dispose();
      const text = toLatin1(bytes).slice(file.indexOf('%PDF-'));
      const start = Number(text.slice(text.lastIndexOf('startxref') + 9).split('\n')[1]);
      expect(text.slice(start)).toMatch(/^(xref|\d+ 0 obj)\n/);
      if (/[Jj]unk|startxref/.test(_)) {
        const prev = Number(/\/Prev (\d+)/.exec(text.slice(start))![1]);
        expect(text.slice(prev)).toMatch(/^(xref|\d+ 0 obj)\n/);
      }
    }
  });

  it('a file cut off in a long last revision is reordered as readers show it', async () => {
    const base = sound(buildClassicPdf);
    const cut = `${base}\n4 0 obj\n${page(2, 250)}\nendobj\n7 0 obj\n<< /Length 9000 >>\nstream\n${'x'.repeat(5000)}`;
    const widths = async (file: Uint8Array) => {
      const doc = await PdfDocument.open(file);
      const all = doc.allPageInfos().map((p) => Math.round(p.width));
      doc.dispose();
      return all;
    };
    expect(await widths(fromLatin1(cut))).toEqual([100, 250, 300]);
    expect(await widths(await reorderPages(fromLatin1(cut), [2, 1, 0]))).toEqual([300, 250, 100]);
  });

  it('a file whose last revision breaks off keeps the text PDFium shows of it', async () => {
    const revision = `\n2 0 obj\n<< /Type /Pages /Kids [5 0 R 4 0 R] /Count 2 >>\nendobj\n9 0 obj\n<< /Length 9000 >>\nstream\n${'x'.repeat(6000)}`;
    const bytes = fromLatin1(sound(buildClassicPdf) + revision);
    const widths = async (file: Uint8Array) => {
      const doc = await PdfDocument.open(file);
      const all = doc.allPageInfos().map((p) => Math.round(p.width));
      doc.dispose();
      return all;
    };
    expect(await widths(bytes)).toEqual([300, 200]);
    expect(await widths(await reorderPages(bytes, [1, 0]))).toEqual([200, 300]);
    // a signed one keeps its signed bytes
    const signed = fromLatin1(
      toLatin1(
        buildClassicPdf(
          [
            { num: 1, body: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [7 0 R] >> >>' },
            { num: 2, body: '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>' },
            ...[3, 4, 5].map((num) => ({ num, body: page(2, (num - 2) * 100) })),
            { num: 7, body: '<< /FT /Sig /T (Sig) /V 8 0 R >>' },
            {
              num: 8,
              body: '<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /ByteRange [0 10 20 10] /Contents <3082000400> >>',
            },
          ],
          1,
        ),
      ) + revision,
    );
    const moved = await reorderPages(signed, [1, 0]);
    expect(await widths(moved)).toEqual([200, 300]);
    expect(Buffer.from(moved.subarray(0, signed.length)).equals(signed)).toBe(true);
  });

  it('a page of a later generation is named by it', async () => {
    let row = 0;
    const file = sound(buildClassicPdf)
      .replace('4 0 obj', '4 2 obj')
      .replace('4 0 R', '4 2 R')
      .replace(/ 00000 n/g, (entry) => (++row === 4 ? ' 00002 n' : entry));
    const bytes = await reorderPages(fromLatin1(file), [2, 1, 0]);
    // PDFium opens a page by its number alone; poppler and others leave it out
    expect(toLatin1(bytes)).toContain('/Kids [ 5 0 R 4 2 R 3 0 R ]');
  });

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
