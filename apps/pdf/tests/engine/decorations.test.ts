// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { applyPdfOps } from '@/headless/apply';
import { get } from '@/engine/pdfdoc/compact';
import { createBlankDocument } from '@/engine/pdfium/create';
import { encryptDocument, PERMISSION } from '@/engine/pdfium/security';
import { PdfDocument } from '@/engine/pdfium/document';
import {
  addBackground,
  addHeaderFooter,
  addPageNumbers,
  addWatermark,
  expandMacros,
} from '@/engine/pdfium/decorations';
import { extractPageText, FPDF_PAGEOBJ_PATH } from '@/engine/pdfium/text';
import { renderPage } from '@/engine/pdfium/render';
import { setFallbackFontSource } from '@/engine/text/config';
import { makeFixture } from './helpers/fixtures';

const style = { font: 'Helvetica' as const, size: 10, color: { r: 0, g: 0, b: 0, a: 255 } };

describe('decorations', () => {
  beforeAll(() => {
    setFallbackFontSource({
      bytes: new Uint8Array(readFileSync('assets/fonts/NotoSans-Regular.ttf')),
    });
  });

  it.each([{ op: 'pdf_page_numbers_add' }, { op: 'pdf_watermark_add', text: 'COPY' }])(
    '$op requires modification permission or the owner password',
    async (op) => {
      const protectedPdf = async (permissions: number) => {
        const doc = await PdfDocument.open(await makeFixture('text'));
        encryptDocument(doc, { userPassword: 'view', ownerPassword: 'owner', permissions });
        const bytes = doc.save();
        doc.dispose();
        return bytes;
      };
      const apply = (bytes: Uint8Array, password: string) =>
        applyPdfOps(bytes, [op], { password, readFile: readFileSync });
      const restricted = await protectedPdf(0);
      expect(await apply(restricted, 'view')).toMatchObject({
        ok: false,
        failure: { error: expect.stringMatching(/owner password/i) },
      });
      expect((await apply(restricted, 'owner')).ok).toBe(true);
      expect((await apply(await protectedPdf(PERMISSION.MODIFY), 'view')).ok).toBe(true);
    },
  );

  it("writes {date} and {time} in the Region's format with Gregorian years", () => {
    vi.stubGlobal('localStorage', { getItem: () => 'TH' });
    const date = new Date(2026, 11, 24, 9, 34, 5);
    expect(expandMacros('{date} {time} {year}', { page: 1, total: 1, date })).toBe(
      '24/12/2026 09:34:05 2026',
    );
    vi.unstubAllGlobals();
  });

  it('limits implicit and explicit page selections across decoration operations', async () => {
    const bytes = await createBlankDocument(1001);
    const numbers = { op: 'pdf_page_numbers_add' };
    const watermark = { op: 'pdf_watermark_add', text: 'OK' };
    for (const [index, ops] of [
      [0, [watermark]],
      [
        1,
        [
          { ...numbers, pages: [1001] },
          { ...watermark, pages: Array.from({ length: 1000 }, (_, i) => i + 1) },
        ],
      ],
    ] as const) {
      const result = await applyPdfOps(bytes, ops, { readFile: readFileSync });
      expect(result.ok ? 'accepted' : result.failure).toMatchObject({
        index,
        error: expect.stringContaining('1000'),
      });
    }
  });

  it.each(['A\0B', 'A\nB', 'A\u007fB', 'A\u0085B'])(
    'refuses watermark control characters in %j',
    async (text) => {
      expect(
        await applyPdfOps(await makeFixture('text'), [{ op: 'pdf_watermark_add', text }], {
          readFile: readFileSync,
        }),
      ).toMatchObject({ ok: false, failure: { error: expect.stringMatching(/text/) } });
    },
  );

  it('refuses page numbers whose ink crosses the visible edge of a selected page', async () => {
    const ops = [{ op: 'pdf_page_numbers_add', margin: 592, size: 20 }];
    expect(
      await applyPdfOps(await makeFixture('two-pages'), ops, { readFile: readFileSync }),
    ).toMatchObject({ ok: false, failure: { error: expect.stringMatching(/page 2/i) } });
  });

  it('expands macros', () => {
    expect(
      expandMacros('Page {page} of {total} - {file}', { page: 2, total: 9, file: 'a.pdf' }),
    ).toBe('Page 2 of 9 - a.pdf');
    expect(expandMacros('{file}', { page: 1, total: 1, file: 'US$& $$.pdf' })).toBe('US$& $$.pdf');
  });

  it('draws a time whose region writes letters the template has not', async () => {
    const doc = await PdfDocument.open(await makeFixture('two-pages'));
    const spec = { header: {}, footer: { center: '{time}' }, margin: 36, style, pages: [0] };
    await addHeaderFooter(doc, { ...spec, region: 'GR', date: new Date(2026, 8, 5, 15) });
    expect(extractPageText(doc, 0)).toContain('μ.μ.');
    doc.dispose();
  });

  it('adds header and footer text that survives a save', async () => {
    const doc = await PdfDocument.open(await makeFixture('two-pages'));
    await addHeaderFooter(doc, {
      header: { left: 'Confidential', right: '{date}' },
      footer: { center: 'Page {page} of {total}' },
      margin: 36,
      style,
      pages: [0, 1],
      date: new Date(2026, 8, 5),
    });
    const saved = doc.save();
    doc.dispose();
    const re = await PdfDocument.open(saved);
    expect(extractPageText(re, 0)).toContain('Confidential');
    expect(extractPageText(re, 0)).toContain('Page 1 of 2');
    expect(extractPageText(re, 1)).toContain('Page 2 of 2');
    re.dispose();
  });

  it('adds page numbers with a start value and non-Latin text via the fallback font', async () => {
    const doc = await PdfDocument.open(await makeFixture('two-pages'));
    await addPageNumbers(doc, {
      position: 'bottom-right',
      format: 'Страница {page}',
      start: 5,
      margin: 20,
      style,
      pages: [1],
    });
    expect(doc.loadedPageIndices()).toEqual([]);
    // Cyrillic is outside base-14, so this went through the bundled Noto Sans.
    expect(extractPageText(doc, 1)).toContain('Страница 5');
    expect(extractPageText(doc, 0)).not.toContain('Страница');
    doc.dispose();
  });

  it('adds a rotated, translucent text watermark on every page', async () => {
    const doc = await PdfDocument.open(await makeFixture('text'));
    const before = doc.m.FPDFPage_CountObjects(doc.page(0));
    doc.releasePage(0);
    await addWatermark(doc, {
      kind: 'text',
      text: 'DRAFT',
      style: { ...style, size: 60 },
      opacity: 0.3,
      rotation: 45,
      position: 'center',
      pages: [0],
    });
    expect(doc.loadedPageIndices()).toEqual([]);
    expect(doc.m.FPDFPage_CountObjects(doc.page(0))).toBe(before + 1);
    expect(extractPageText(doc, 0)).toContain('DRAFT');
    const bmp = renderPage(doc, 0, { scale: 0.5 });
    // Something grey landed near the page centre.
    const cx = Math.floor(bmp.width / 2);
    let nonWhite = 0;
    for (let y = Math.floor(bmp.height * 0.3); y < bmp.height * 0.7; y++) {
      const i = (y * bmp.width + cx) * 4;
      if (bmp.data[i]! < 250) nonWhite++;
    }
    expect(nonWhite).toBeGreaterThan(0);
    doc.dispose();
  });

  it('saves a watermark picture once, however often it is drawn', async () => {
    const doc = await PdfDocument.open(await createBlankDocument(3));
    // half transparent, so it has a mask too
    const rgba = Uint8Array.from({ length: 40 * 40 * 4 }, (_, i) => (i % 4 === 3 ? 128 : i % 251));
    await addWatermark(doc, {
      kind: 'image',
      image: { rgba, width: 40, height: 40 },
      opacity: 0.5,
      rotation: 0,
      scale: 0.2,
      position: 'tile',
      pages: [0, 1, 2],
    });
    const drawn = renderPage(doc, 2, { scale: 0.5 }).data;
    const saved = await PdfDocument.open(doc.save());
    const pdf = saved.readForCopy();
    const pictures = pdf.numbers.filter((num) => get(pdf.object(num).value, 'ColorSpace'));
    expect(pictures).toHaveLength(2);
    expect(saved.m.FPDFPage_CountObjects(saved.page(2))).toBe(12);
    expect(renderPage(saved, 2, { scale: 0.5 }).data).toEqual(drawn);
    saved.dispose();
    doc.dispose();
  });

  it('PDFium holds a watermark picture once, however many pages it tiles', async () => {
    const doc = await PdfDocument.open(await createBlankDocument(100));
    // noise, which does not compress: 120 KB a copy
    let seed = 1;
    const rgba = Uint8Array.from({ length: 200 * 200 * 4 }, (_, i) =>
      i % 4 === 3 ? 255 : (seed = (seed * 16807) % 2147483647) & 255,
    );
    await addWatermark(doc, {
      kind: 'image',
      image: { rgba, width: 200, height: 200 },
      opacity: 0.5,
      rotation: 30,
      scale: 0.2,
      position: 'tile',
      pages: Array.from({ length: 100 }, (_, i) => i),
    });
    // as PDFium writes it, before the save shares what is the same
    expect(doc.rawSave().bytes.length).toBeLessThan(1_000_000);
    expect(doc.m.FPDFPage_CountObjects(doc.page(99))).toBe(12);
    const { data } = renderPage(doc, 99, { scale: 0.2 });
    expect(data.some((value) => value < 200)).toBe(true);
    doc.dispose();
  });

  it('inserts a background beneath existing content', async () => {
    const doc = await PdfDocument.open(await makeFixture('text'));
    addBackground(doc, { color: { r: 255, g: 240, b: 200, a: 255 }, opacity: 1, pages: [0] });
    const page = doc.page(0);
    expect(doc.m.FPDFPageObj_GetType(doc.m.FPDFPage_GetObject(page, 0))).toBe(FPDF_PAGEOBJ_PATH);
    const saved = doc.save();
    doc.dispose();
    const re = await PdfDocument.open(saved);
    const bmp = renderPage(re, 0, { scale: 0.2 });
    expect(bmp.data[2]).toBeLessThan(230); // blue channel of the tint at the top-left pixel
    expect(extractPageText(re, 0)).toContain('Hello One True Doc');
    re.dispose();
  });
});
