// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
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

  it('expands macros', () => {
    expect(
      expandMacros('Page {page} of {total} - {file}', { page: 2, total: 9, file: 'a.pdf' }),
    ).toBe('Page 2 of 9 - a.pdf');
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
    // Cyrillic is outside base-14, so this went through the bundled Noto Sans.
    expect(extractPageText(doc, 1)).toContain('Страница 5');
    expect(extractPageText(doc, 0)).not.toContain('Страница');
    doc.dispose();
  });

  it('adds a rotated, translucent text watermark on every page', async () => {
    const doc = await PdfDocument.open(await makeFixture('text'));
    const before = doc.m.FPDFPage_CountObjects(doc.page(0));
    await addWatermark(doc, {
      kind: 'text',
      text: 'DRAFT',
      style: { ...style, size: 60 },
      opacity: 0.3,
      rotation: 45,
      position: 'center',
      pages: [0],
    });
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
    expect(extractPageText(re, 0)).toContain('Hello GladOffice PDF');
    re.dispose();
  });
});
