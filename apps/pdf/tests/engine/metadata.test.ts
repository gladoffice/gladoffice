// SPDX-License-Identifier: Apache-2.0
import { PDFDocument, PDFHexString, PDFName, PDFString } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { rotatePages } from '@/engine/pdfium/pages';
import { PdfDocument } from '@/engine/pdfium/document';
import { clearMetadata, fromPdfDate, readMetadata, writeMetadata } from '@/engine/pdfium/metadata';
import { readPdfInfo, writePdfInfo } from '@/engine/pdfium/info';
import { encryptDocument } from '@/engine/pdfium/security';
import { makeFixture } from './helpers/fixtures';
import { buildClassicPdf, buildXrefStreamPdf } from './text/pdfFixtures';

describe('metadata', () => {
  it('Remove metadata leaves only Producer', async () => {
    const source = buildClassicPdf(
      [
        { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
        { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
        { num: 3, body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>' },
        {
          num: 4,
          body: '<< /Author (Jane) /Producer (Press) /Trapped /True /Stra#DFe (Road) /__proto__ (Other) >>',
        },
      ],
      1,
    );
    const doc = await PdfDocument.open(
      Buffer.from(
        Buffer.from(source).toString('latin1').replace('/Root', '/Info 4 0 R /Root'),
        'latin1',
      ),
    );
    clearMetadata(doc);
    const saved = Buffer.from(doc.save()).toString('latin1');
    doc.dispose();
    expect(saved).toContain('Press');
    expect(saved).not.toMatch(/Trapped|Jane|Road|Other|__proto__/);
  });

  it('rotation keeps the Info after cross-reference repair', async () => {
    const source = buildClassicPdf(
      [
        { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
        { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
        { num: 3, body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>' },
        { num: 4, body: '<< /Title (Lease) /Author (Jane) /CreationDate (D:20260101) >>' },
      ],
      1,
    );
    const damaged = Buffer.from(source)
      .toString('latin1')
      .replace('/Root', '/Info 4 0 R /Root')
      .replace(/startxref\s+\d+/, 'startxref 12');
    const doc = await PdfDocument.open(Buffer.from(damaged, 'latin1'));
    rotatePages(doc, [0], 1);
    const saved = await PdfDocument.open(doc.save());
    expect(readMetadata(saved)).toMatchObject({
      title: 'Lease',
      author: 'Jane',
      creationDate: 'D:20260101',
    });
    saved.dispose();
    doc.dispose();
  });

  it('writes, reads and clears the info dictionary', async () => {
    const doc = await PdfDocument.open(await makeFixture('blank'));
    writeMetadata(doc, {
      title: 'GladOffice spec',
      author: 'Tom Chen',
      keywords: 'pdf, editor',
      creationDate: 'D:20260905120000Z',
      custom: { Project: 'GladOffice', 'bad key!': 'ignored' },
    });
    const saved = doc.save();
    doc.dispose();
    const re = await PdfDocument.open(saved);
    const meta = readMetadata(re);
    expect(meta).toMatchObject({
      title: 'GladOffice spec',
      author: 'Tom Chen',
      keywords: 'pdf, editor',
      creationDate: 'D:20260905120000Z',
    });
    expect(meta.custom).toEqual({ Project: 'GladOffice' });
    clearMetadata(re);
    const cleared = readMetadata(re);
    expect(cleared.title).toBe('');
    expect(cleared.author).toBe('');
    expect(cleared.custom).toEqual({});
    re.dispose();
  });

  it.each([buildClassicPdf, buildXrefStreamPdf])(
    'keeps the Info set on a PDF that had none (%#)',
    async (build) => {
      const source = build(
        [
          { num: 1, body: '<< /Type /Catalog /Pages 2 0 R /Outlines 4 0 R >>' },
          { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
          { num: 3, body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>' },
          { num: 4, body: '<< /Title (Not the Info) >>' },
        ],
        1,
      );
      const info = { title: 'My lease 王', author: 'Jane', custom: { Project: 'X' } };
      for (const mode of ['full', 'incremental', 'encrypted', 'rewritten']) {
        const doc = await PdfDocument.open(source);
        writeMetadata(doc, info);
        if (mode === 'encrypted')
          encryptDocument(doc, { userPassword: 'user', ownerPassword: 'owner' });
        if (mode === 'rewritten') doc.scrubOnSave({ xfa: true });
        const saved = doc.save({ incremental: mode === 'incremental' });
        doc.dispose();
        const back = await PdfDocument.open(saved, mode === 'encrypted' ? 'user' : undefined);
        expect([mode, readMetadata(back)]).toMatchObject([mode, info]);
        clearMetadata(back);
        expect(Buffer.from(back.save()).includes('Jane')).toBe(false);
        back.dispose();
      }
    },
  );

  it('the Info reads only what the common metadata accepts', async () => {
    const doc = await PdfDocument.open(await makeFixture('blank'));
    writePdfInfo(doc, { title: 'x'.repeat(5000), language: ['en_US'] });
    const { title, language } = readPdfInfo(doc);
    expect([title?.length, language]).toEqual([4096, undefined]);
    doc.dispose();
  });

  it("a PDF's language is read and written as other programs write and read it", async () => {
    const key = PDFName.of('Lang');
    for (const value of [PDFString.of('de-CH'), PDFHexString.fromText('de-CH')]) {
      const made = await PDFDocument.create();
      made.addPage();
      made.catalog.set(key, value);
      const doc = await PdfDocument.open(await made.save());
      expect(readPdfInfo(doc).language).toEqual(['de-CH']);
      writePdfInfo(doc, { language: ['fr-CA'] });
      const saved = await PDFDocument.load(doc.save());
      expect(saved.catalog.lookup(key, PDFString, PDFHexString).decodeText()).toBe('fr-CA');
      writePdfInfo(doc, { language: [] });
      expect(readPdfInfo(doc).language).toBeUndefined();
      doc.dispose();
    }
  });

  it('parses PDF dates', () => {
    const d = fromPdfDate("D:20260905153000+02'00'");
    expect(d?.toISOString()).toBe('2026-09-05T13:30:00.000Z');
    expect(fromPdfDate('garbage')).toBeNull();
  });
});
