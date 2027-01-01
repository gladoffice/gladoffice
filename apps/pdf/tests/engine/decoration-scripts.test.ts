// SPDX-License-Identifier: Apache-2.0
// Marks in scripts that have a font of their own (docs/spec/editors/pdf.md, Marks on many pages).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import './helpers/pdfium';
import { loadFontPackage, serveOwnOrigin } from './helpers/ownOrigin';
import { resetFallbackFonts } from '@/engine/fonts/fallback';
import { get } from '@/engine/pdfdoc/compact';
import { createBlankDocument } from '@/engine/pdfium/create';
import { decorate } from '@/engine/pdfium/decorate';
import { readDecorationGroups } from '@/engine/pdfium/decoration-groups';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import { applyPdfOps } from '@/headless/apply';
import { pdfPagePixels } from '@/headless/convert';
import { configureFonts } from '@/web/fonts';

beforeAll(loadFontPackage, 120_000);
beforeEach(() => {
  serveOwnOrigin();
  configureFonts(undefined, 'http://localhost/');
  resetFallbackFonts();
});
afterEach(() => vi.unstubAllGlobals());

/** Blank pages with the marks that the CLI and the MCP server put on them. */
async function marked(pages: number, ...ops: Record<string, unknown>[]): Promise<Uint8Array> {
  const result = await applyPdfOps(await createBlankDocument(pages), ops, {
    readFile: readFileSync,
  });
  if (!result.ok) throw new Error(JSON.stringify(result.failure));
  return result.bytes!;
}

const letters = (text: string) => [...text.replace(/[\s\u200d]/g, '')].sort().join('');

/** The box of what is drawn on a page, in points from its top left corner. */
async function inked(bytes: Uint8Array, index = 0): Promise<number[]> {
  const xs: number[] = [];
  const ys: number[] = [];
  await pdfPagePixels(bytes, 72, ({ pageIndex, rgba, width }) => {
    if (pageIndex !== index) return;
    for (let at = 0; at < rgba.length; at += 4)
      if (rgba[at]! < 245) {
        xs.push((at / 4) % width);
        ys.push(Math.floor(at / 4 / width));
      }
  });
  const ends = (all: number[]) => [
    all.reduce((a, b) => Math.min(a, b), Infinity),
    all.reduce((a, b) => Math.max(a, b), -Infinity),
  ];
  const [[left, right], [top, bottom]] = [ends(xs), ends(ys)] as [number[], number[]];
  return [left!, top!, right!, bottom!];
}

const SCRIPTS = [
  ['Arabic', 'سري للغاية'],
  ['Arabic beside Latin and Chinese', 'DRAFT مسودة 草稿'],
  ['Hebrew', 'טיוטה'],
  ['Thai', 'ลับที่สุด'],
  ['Hindi', 'गोपनीय'],
  ['Korean', '대외비'],
];

it.each(SCRIPTS)(
  'a watermark in %s is drawn in the middle and read back',
  { timeout: 60_000 },
  async (_, text) => {
    const bytes = await marked(1, { op: 'pdf_watermark_add', text, rotation: 0, size: 48 });
    const doc = await PdfDocument.open(bytes);
    expect(letters(extractPageText(doc, 0))).toBe(letters(text));
    expect(readDecorationGroups(doc)).toMatchObject([{ kind: 'watermark', pages: [0] }]);
    doc.dispose();
    const [left, top, right, bottom] = (await inked(bytes)) as [number, number, number, number];
    expect(right - left).toBeGreaterThan(60);
    expect(Math.abs((left + right) / 2 - 595 / 2)).toBeLessThan(4);
    expect(Math.abs((top + bottom) / 2 - 842 / 2)).toBeLessThan(15);
  },
);

it(
  'headers, footers, page numbers and Bates numbers take the same scripts',
  { timeout: 60_000 },
  async () => {
    const pages = [1, 2, 3];
    const bytes = await marked(
      3,
      {
        op: 'pdf_header_footer_add',
        pages,
        header: 'تقرير سنوي',
        footer: 'صفحة {page} من {total}',
        margin: 30,
        size: 12,
      },
      { op: 'pdf_page_numbers_add', pages, position: 'bottom-right', format: 'หน้า {page}' },
      { op: 'pdf_bates_add', pages, position: 'top-left', prefix: 'תיק-', start: 7, digits: 4 },
    );
    const doc = await PdfDocument.open(bytes);
    const expected = 'تقرير سنوي صفحة 2 من 3 หน้า 2 תיק-0008';
    expect(letters(extractPageText(doc, 1))).toBe(letters(expected));
    // one program for all pages of a mark, however many texts it draws
    const pdf = doc.readForCopy();
    const fonts = pdf.numbers.filter((num) => get(pdf.object(num).value, 'Length1'));
    expect(fonts.length).toBeLessThanOrEqual(6);
    doc.dispose();
  },
);

it('letters that join are no darker where they meet', { timeout: 60_000 }, async () => {
  const op = { op: 'pdf_watermark_add', rotation: 0, size: 120, color: '#000000', opacity: 0.25 };
  const darkest = async (text: string) => {
    let value = 255;
    await pdfPagePixels(await marked(1, { ...op, text }), 72, ({ rgba }) => {
      for (let at = 0; at < rgba.length; at += 4) value = Math.min(value, rgba[at]!);
    });
    return value;
  };
  expect(Math.abs((await darkest('سري')) - (await darkest('O')))).toBeLessThanOrEqual(2);
});

it('a watermark in Arabic can be taken out again', { timeout: 60_000 }, async () => {
  const bytes = await marked(2, { op: 'pdf_watermark_add', text: 'سري', position: 'tile' });
  const doc = await PdfDocument.open(bytes);
  expect(extractPageText(doc, 1)).toContain('سري');
  const [group] = readDecorationGroups(doc);
  const plain = await PdfDocument.open(
    (await decorate(doc, { kind: 'remove', groupId: group!.id }))!,
  );
  expect(readDecorationGroups(plain)).toEqual([]);
  expect(extractPageText(plain, 1).trim()).toBe('');
  doc.dispose();
  plain.dispose();
});

it('a character that no font has is still refused', { timeout: 60_000 }, async () => {
  await expect(marked(1, { op: 'pdf_watermark_add', text: 'سري ᚠ' })).rejects.toThrow(/ᚠ|cover/);
});

const hasPdftotext = (() => {
  try {
    execFileSync('pdftotext', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

it.skipIf(!hasPdftotext).each(SCRIPTS)(
  'pdftotext reads a watermark in %s in its order',
  { timeout: 60_000 },
  async (_, text) => {
    const input = await marked(1, { op: 'pdf_watermark_add', text, rotation: 0 });
    const read = execFileSync('pdftotext', ['-', '-'], { input }).toString();
    // it marks the direction of text from the right, and may see a gap beside a letter's dots
    expect(read.replace(/[\s\u200d\u202a-\u202e]/g, '')).toBe(text.replaceAll(' ', ''));
  },
);
