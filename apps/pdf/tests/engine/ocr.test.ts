// SPDX-License-Identifier: Apache-2.0
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createRectObject,
  createTextObject,
  generateContent,
  insertObject,
} from '@/engine/pdfium/objects';
import { PdfDocument } from '@/engine/pdfium/document';
import { ocrPages, pageHasText } from '@/engine/ocr';
import { rasterizePage } from '@/engine/pdfium/redact';
import { rotatePages } from '@/engine/pdfium/pages';
import { extractPageText } from '@/engine/pdfium/text';
import { searchPage } from '@/engine/pdfium/textsel';
import { renderPage } from '@/engine/pdfium/render';
import { makeFixture } from './helpers/fixtures';

const assets = { langPath: join(process.cwd(), 'assets', 'tessdata'), cacheMethod: 'none' };

function darkPixels(doc: PdfDocument, page: number): number {
  const bmp = renderPage(doc, page, { scale: 0.5, annotations: false });
  let n = 0;
  for (let i = 0; i < bmp.data.length; i += 4) if (bmp.data[i]! < 128) n++;
  return n;
}

describe('OCR', () => {
  it('adds a searchable, invisible text layer to a scanned page', async () => {
    const doc = await PdfDocument.open(await makeFixture('text'));
    const original = searchPage(doc, 0, 'Hello')[0]!.rects[0]!;
    await rasterizePage(doc, 0, 200);
    expect(pageHasText(doc, 0)).toBe(false);
    const before = darkPixels(doc, 0);
    const result = await ocrPages(doc, [0], { assets, dpi: 200 });
    expect(result.pagesProcessed).toBe(1);
    expect(result.words).toBeGreaterThan(0);
    const text = extractPageText(doc, 0);
    expect(text).toContain('Hello');
    // The recognised word sits where the original was, and nothing visible changed.
    const hit = searchPage(doc, 0, 'Hello')[0]!.rects[0]!;
    expect(Math.abs(hit.left - original.left)).toBeLessThan(6);
    expect(Math.abs(hit.bottom - original.bottom)).toBeLessThan(12);
    expect(Math.abs(darkPixels(doc, 0) - before)).toBeLessThan(20);
    // Survives a save.
    const re = await PdfDocument.open(doc.save());
    expect(extractPageText(re, 0)).toContain('Hello');
    re.dispose();
    doc.dispose();
  }, 120_000);

  it('skips pages that already have text and handles rotated pages', async () => {
    const doc = await PdfDocument.open(await makeFixture('text'));
    const skipped = await ocrPages(doc, [0], { assets });
    expect(skipped).toEqual({ pagesProcessed: 0, pagesSkipped: 1, pagesFailed: 0, words: 0 });
    await rasterizePage(doc, 0, 200);
    rotatePages(doc, [0], 1);
    const result = await ocrPages(doc, [0], { assets, dpi: 200 });
    expect(result.pagesProcessed).toBe(1);
    expect(extractPageText(doc, 0)).toContain('Hello');
    doc.dispose();
  }, 120_000);
});

async function scanWithHeader(picture: boolean) {
  const doc = await PdfDocument.open(await makeFixture('blank'));
  const color = { r: 0, g: 0, b: 0, a: 255 };
  function line(text: string, size: number, y: number) {
    insertObject(
      doc,
      0,
      createTextObject(doc, text, { font: 'Helvetica', size, color }, { x: 72, y, anchor: 'left' }),
    );
  }
  if (picture) {
    for (let i = 0; i < 7; i++)
      insertObject(
        doc,
        0,
        createRectObject(doc, 72 + 42 * i, 700, 36, 48 + ((i * 37) % 70), {
          fill: { ...color, b: 160 },
        }),
      );
  } else line('TITLE', 96, 700);
  for (let i = 0; i < 6; i++) line('The quick brown fox jumps over the lazy dog', 14, 620 - i * 22);
  generateContent(doc, 0);
  await rasterizePage(doc, 0, 300);
  return doc;
}

it('recovers a large scanned title above body text at its original size', async () => {
  const doc = await scanWithHeader(false);
  try {
    await ocrPages(doc, [0], { assets });
    expect(extractPageText(doc, 0)).toMatch(/^TITLE\s+The quick/);
    const box = searchPage(doc, 0, 'TITLE')[0]!.rects[0]!;
    expect(Math.abs(box.left - 72)).toBeLessThan(6);
    expect(Math.abs(box.bottom - 700)).toBeLessThan(10);
    expect(Math.abs(box.right - 328)).toBeLessThan(12);
  } finally {
    doc.dispose();
  }
}, 120_000);

it('keeps a scanned picture out of the searchable text', async () => {
  const doc = await scanWithHeader(true);
  try {
    await ocrPages(doc, [0], { assets });
    expect(extractPageText(doc, 0).trim().split(/\s+/)).toEqual(
      Array(6).fill('The quick brown fox jumps over the lazy dog').join(' ').split(' '),
    );
  } finally {
    doc.dispose();
  }
}, 120_000);
