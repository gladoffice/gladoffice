// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import { encryptFixture, makeFixture } from './helpers/fixtures';

describe('PdfDocument', () => {
  it('opens a two-page fixture and reports sizes', async () => {
    const doc = await PdfDocument.open(await makeFixture('two-pages'));
    expect(doc.pageCount).toBe(2);
    expect(doc.pageInfo(0)).toMatchObject({ index: 0, width: 595, height: 842, rotation: 0 });
    expect(doc.pageInfo(1)).toMatchObject({ index: 1, width: 842, height: 595 });
    expect(doc.allPageInfos()).toHaveLength(2);
    const page = doc.page(1);
    expect(page).not.toBe(0);
    expect(doc.hasLoadedPage(1)).toBe(true);
    doc.releasePage(1);
    expect(doc.hasLoadedPage(1)).toBe(false);
    doc.dispose();
    expect(doc.isDisposed).toBe(true);
  });

  it('rejects garbage with INVALID_FILE', async () => {
    await expect(PdfDocument.open(new Uint8Array([1, 2, 3]))).rejects.toMatchObject({
      code: 'INVALID_FILE',
    });
  });

  it('requires a password for encrypted files', async () => {
    const enc = await encryptFixture(await makeFixture('blank'), 'user', 'owner');
    await expect(PdfDocument.open(enc)).rejects.toMatchObject({ code: 'NEEDS_PASSWORD' });
    await expect(PdfDocument.open(enc, 'nope')).rejects.toMatchObject({ code: 'WRONG_PASSWORD' });
    const doc = await PdfDocument.open(enc, 'user');
    expect(doc.pageCount).toBe(1);
    doc.dispose();
  });

  it('saves full and incremental copies that reopen', async () => {
    const original = await makeFixture('rect');
    const doc = await PdfDocument.open(original);
    const full = doc.save();
    const incremental = doc.save({ incremental: true });
    doc.dispose();
    expect(full.length).toBeGreaterThan(100);
    // An incremental save starts with the original bytes untouched.
    expect(incremental.length).toBeGreaterThanOrEqual(original.length);
    expect(Array.from(incremental.subarray(0, original.length))).toEqual(Array.from(original));
    const again = await PdfDocument.open(incremental);
    expect(again.pageCount).toBe(1);
    again.dispose();
  });
});
