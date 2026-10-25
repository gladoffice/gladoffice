// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import { addBatesNumbers, batesLabel } from '@/engine/pdfium/bates';
import { compareDocuments, comparePage } from '@/engine/compare';
import { rotatePages } from '@/engine/pdfium/pages';
import { extractPageText } from '@/engine/pdfium/text';
import { renderPage } from '@/engine/pdfium/render';
import { makeFixture } from './helpers/fixtures';

const options = {
  start: 999,
  digits: 5,
  prefix: 'CASE-',
  suffix: '-A',
  position: 'bottom-right' as const,
  margin: 24,
  style: { font: 'Helvetica' as const, size: 12, color: { r: 0, g: 0, b: 0, a: 255 } },
  pages: [0, 1],
};

describe('Bates numbering', () => {
  it('numbers selected pages sequentially and places labels inside a rotated page', async () => {
    const doc = await PdfDocument.open(await makeFixture('two-pages'));
    rotatePages(doc, [1], 1);
    expect(await addBatesNumbers(doc, options)).toBe(1001);
    const reopened = await PdfDocument.open(doc.save());
    expect(extractPageText(reopened, 0)).toContain('CASE-00999-A');
    expect(extractPageText(reopened, 1)).toContain('CASE-01000-A');
    const bitmap = renderPage(reopened, 1, { scale: 1 });
    let dark = 0;
    for (let y = bitmap.height - 45; y < bitmap.height - 20; y++)
      for (let x = bitmap.width - 140; x < bitmap.width - 20; x++)
        if (bitmap.data[(y * bitmap.width + x) * 4]! < 80) dark++;
    expect(dark).toBeGreaterThan(40);
    doc.dispose();
    reopened.dispose();
  });
  it('rejects invalid numbers rather than reusing or truncating identifiers', () => {
    expect(batesLabel({ ...options, start: 99999 }, 1)).toBe('CASE-100000-A');
    expect(() => batesLabel({ ...options, start: Number.MAX_SAFE_INTEGER }, 1)).toThrow();
    expect(() => batesLabel({ ...options, start: -1 }, 0)).toThrow();
  });
});
describe('document comparison', () => {
  it('detects visual changes and added pages without modifying either document', async () => {
    const original = await makeFixture('text');
    const a = await PdfDocument.open(original),
      b = await PdfDocument.open(original);
    expect(comparePage(a, b, 0, 300).status).toBe('same');
    await addBatesNumbers(b, { ...options, pages: [0] });
    const changed = comparePage(a, b, 0, 300);
    expect(changed.status).toBe('changed');
    expect(changed.changedPixels).toBeGreaterThan(0);
    expect(changed.textAfter).toContain('CASE-00999-A');
    expect(extractPageText(a, 0)).not.toContain('CASE-');
    const c = await PdfDocument.open(await makeFixture('two-pages'));
    const reports = await compareDocuments(a, c);
    expect(reports[1]!.status).toBe('added');
    a.dispose();
    b.dispose();
    c.dispose();
  });
  it('honors cancellation before starting a page', async () => {
    const doc = await PdfDocument.open(await makeFixture('text'));
    const abort = new AbortController();
    abort.abort();
    await expect(compareDocuments(doc, doc, { signal: abort.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    doc.dispose();
  });
});
