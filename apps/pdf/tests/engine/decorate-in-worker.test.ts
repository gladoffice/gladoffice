// SPDX-License-Identifier: Apache-2.0
// What a worker, which has no page, is told for a decoration (docs/spec/editors/pdf.md, Marks on many pages).
import './helpers/pdfium';
import { afterEach, expect, it, vi } from 'vitest';
import { operate } from '@/app/document/operations';
import type { DecorationEdit } from '@/engine/pdfium/decorate';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import { getCjkRegion } from '@/engine/text/config';
import { makeFixture } from './helpers/fixtures';

afterEach(() => vi.unstubAllGlobals());

const style = { font: 'Helvetica', size: 10, color: { r: 0, g: 0, b: 0, a: 255 } } as const;
const header = (center: string): DecorationEdit => ({
  kind: 'headerFooter',
  spec: { header: { center }, footer: {}, margin: 20, style, pages: [0, 1] },
});
const page = { fonts: 'https://app.test/', cjk: 'JP', region: 'DE' } as const;
const run = async (edit: DecorationEdit, progress?: () => void) => {
  const bytes = await makeFixture('two-pages');
  return operate({ name: 'decorate', bytes, password: undefined, args: [edit, page] }, progress);
};

it("a date is written as the page's Region writes it, and each page is reported", async () => {
  expect(typeof document).toBe('undefined');
  const edit = header('{date}');
  if (edit.kind === 'headerFooter') edit.spec.date = new Date(2026, 11, 24);
  const progress = vi.fn();
  const doc = await PdfDocument.open(await run(edit, progress));
  expect(extractPageText(doc, 1)).toContain('24.12.2026');
  doc.dispose();
  expect(progress).toHaveBeenCalledTimes(2);
  expect(getCjkRegion()).toBe('JP');
});

it('a font that does not arrive is named as such, for the page to word', async () => {
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
  await expect(run(header('日本'))).rejects.toMatchObject({ code: 'FONT_DOWNLOAD' });
});
