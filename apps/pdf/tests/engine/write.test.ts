// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/pdf.md, PDFium off the page thread (What a save costs).
import { randomBytes } from 'node:crypto';
import { expect, it } from 'vitest';
import './helpers/pdfium';
import { buildClassicPdf, streamBody } from './text/pdfFixtures';
import { compactRedactedPdf, readCanonicalPdf } from '@/engine/pdfdoc/compact';
import { PdfDocument } from '@/engine/pdfium/document';
import { rotatePages } from '@/engine/pdfium/pages';
import { getPdfium } from '@/engine/pdfium/module';
import { heapU8 } from '@/engine/pdfium/memory';
import { toLatin1 } from '@/engine/text/pdfdoc/bytes';

const MB = 1 << 20;

// in this order, as PDFium's memory never shrinks; it copies the largest stream a few times
it.each([
  [48, 36],
  [1, 100],
])(
  'a save takes the document again of PDFium memory, and a few times its largest stream (%i of 24 MB)',
  async (streams, limit) => {
    const names = Array.from({ length: streams }, (_, i) => `/X${i} ${5 + i} 0 R`).join(' ');
    const doc = await PdfDocument.open(
      buildClassicPdf(
        [
          { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
          { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
          {
            num: 3,
            body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 9 9] /Contents 4 0 R ${names} >>`,
          },
          { num: 4, body: streamBody('', 'q Q') },
          ...Array.from({ length: streams }, (_, i) => ({
            num: 5 + i,
            body: streamBody('', randomBytes((24 * MB) / streams).toString('latin1')),
          })),
        ],
        1,
      ),
    );
    rotatePages(doc, [0], 1);
    const memory = heapU8(await getPdfium()).length;
    const saved = doc.save();
    expect(heapU8(await getPdfium()).length - memory).toBeLessThan(limit * MB);
    expect(saved.length).toBeGreaterThan(24 * MB);
    doc.dispose();
  },
);

it('an object is read whole wherever the text read at first ends', () => {
  const lengths = Array.from({ length: 160 }, (_, i) => 880 + i);
  const pdf = (length: number) =>
    buildClassicPdf(
      [
        { num: 1, body: '<< /Type /Catalog /Kept 2 0 R /Hidden 4 0 R >>' },
        {
          num: 2,
          body: streamBody(`/Pad (${'x'.repeat(length)}) /N 12345 /R 3 0 R /S <616263>`, 'endobj'),
        },
        { num: 3, body: `[${'0 '.repeat(length)}4 0 R /Name (a\\)b) 5 0 R]` },
        { num: 4, body: '(HIDDEN)' },
        { num: 5, body: '(LAST)' },
      ],
      1,
    );
  for (const length of lengths) {
    const saved = compactRedactedPdf(pdf(length), new Set([4]));
    const text = toLatin1(saved);
    expect(text).toContain(
      `(${'x'.repeat(length)})/N 12345/R 3 0 R/S <616263>`.replaceAll(/([)5R])\//g, '$1 /'),
    );
    expect(text).toContain('0 /Name (a\\)b) 5 0 R]');
    expect(text).not.toContain('HIDDEN');
    expect(readCanonicalPdf(saved).numbers).toEqual([1, 2, 3, 5]);
  }
});
