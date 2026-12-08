// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import { clearMetadata, fromPdfDate, readMetadata, writeMetadata } from '@/engine/pdfium/metadata';
import { readPdfInfo, writePdfInfo } from '@/engine/pdfium/info';
import { makeFixture } from './helpers/fixtures';

describe('metadata', () => {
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

  it('the Info reads only what the common metadata accepts', async () => {
    const doc = await PdfDocument.open(await makeFixture('blank'));
    writePdfInfo(doc, { title: 'x'.repeat(5000), language: ['en_US'] });
    const { title, language } = readPdfInfo(doc);
    expect([title?.length, language]).toEqual([4096, undefined]);
    doc.dispose();
  });

  it('parses PDF dates', () => {
    const d = fromPdfDate("D:20260905153000+02'00'");
    expect(d?.toISOString()).toBe('2026-09-05T13:30:00.000Z');
    expect(fromPdfDate('garbage')).toBeNull();
  });
});
