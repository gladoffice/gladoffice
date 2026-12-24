// SPDX-License-Identifier: Apache-2.0
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { addAttachment } from '@/engine/pdfium/attachments';
import { PdfDocument } from '@/engine/pdfium/document';
import { reorderPages } from '@/engine/pdfdoc/reorder';
import { RawPdf } from '@/engine/text/pdfdoc/raw';
import { buildClassicPdf } from './text/pdfFixtures';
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
