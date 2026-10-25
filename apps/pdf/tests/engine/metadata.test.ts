// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import {
  clearMetadata,
  fromPdfDate,
  readMetadata,
  toPdfDate,
  writeMetadata,
} from '@/engine/pdfium/metadata';
import { makeFixture } from './helpers/fixtures';

describe('metadata', () => {
  it('writes, reads and clears the info dictionary', async () => {
    const doc = await PdfDocument.open(await makeFixture('blank'));
    writeMetadata(doc, {
      title: 'GladOffice PDF spec',
      author: 'Tom Chen',
      keywords: 'pdf, editor',
      creationDate: 'D:20260905120000Z',
      custom: { Project: 'gladoffice-pdf', 'bad key!': 'ignored' },
    });
    const saved = doc.save();
    doc.dispose();
    const re = await PdfDocument.open(saved);
    const meta = readMetadata(re);
    expect(meta).toMatchObject({
      title: 'GladOffice PDF spec',
      author: 'Tom Chen',
      keywords: 'pdf, editor',
      creationDate: 'D:20260905120000Z',
    });
    expect(meta.custom).toEqual({ Project: 'gladoffice-pdf' });
    clearMetadata(re);
    const cleared = readMetadata(re);
    expect(cleared.title).toBe('');
    expect(cleared.author).toBe('');
    expect(cleared.custom).toEqual({});
    re.dispose();
  });

  it('formats and parses PDF dates', () => {
    const d = fromPdfDate("D:20260905153000+02'00'");
    expect(d?.toISOString()).toBe('2026-09-05T13:30:00.000Z');
    expect(fromPdfDate('garbage')).toBeNull();
    const round = fromPdfDate(toPdfDate(new Date(2026, 0, 2, 3, 4, 5)));
    expect(round?.getFullYear()).toBe(2026);
    expect(round?.getHours()).toBe(3);
  });
});
