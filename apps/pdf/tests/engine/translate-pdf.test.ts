// SPDX-License-Identifier: Apache-2.0
// Translate document in PDFs: the pages read and written (docs/spec/translate-document.md).
import { readFileSync } from 'node:fs';
import { degrees, PDFDocument, rgb, StandardFonts, type PDFPage } from 'pdf-lib';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import './helpers/pdfium';
import { encryptFixture } from './helpers/fixtures';
import { loadFontPackage, serveOwnOrigin } from './helpers/ownOrigin';
import { taggedPdf } from './helpers/tagged';
import { resetFallbackFonts } from '@/engine/fonts/fallback';
import { get, resolveValue } from '@/engine/pdfdoc/compact';
import { PdfDocument } from '@/engine/pdfium/document';
import { addLink, readLinks } from '@/engine/pdfium/links';
import { extractPageText, readLetters } from '@/engine/pdfium/text';
import { createSelfSignedId, signDocument, verifySignatures } from '@/engine/sign';
import { readPdfTexts, writePdfTexts } from '@/engine/translate';
import { applyPdfOps } from '@/headless/apply';
import { configureFonts } from '@/web/fonts';

const FIXTURES = new URL('../fixtures/', import.meta.url);
const fixture = (name: string) => new Uint8Array(readFileSync(new URL(name, FIXTURES)));

async function pdfWith(draw: (page: PDFPage, pdf: PDFDocument) => unknown): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([400, 400]);
  page.setFont(await pdf.embedFont(StandardFonts.Helvetica));
  page.setFontSize(12);
  await draw(page, pdf);
  return pdf.save();
}

async function opened<T>(bytes: Uint8Array, read: (doc: PdfDocument) => T | Promise<T>): Promise<T> {
  const doc = await PdfDocument.open(bytes);
  try {
    return await read(doc);
  } finally {
    doc.dispose();
  }
}

const textsIn = (bytes: Uint8Array) => opened(bytes, (doc) => readPdfTexts(doc));

/** The PDF with each text replaced by what `by` makes of it. */
async function translated(
  bytes: Uint8Array,
  lang: string,
  by: (text: string, id: string) => string | undefined,
) {
  const { texts } = await textsIn(bytes);
  const given = texts.flatMap(({ id, text }) => {
    const own = by(text, id);
    return own === undefined ? [] : [[id, own]];
  });
  return opened(bytes, (doc) => writePdfTexts(doc, Object.fromEntries(given), lang));
}

const pageText = (bytes: Uint8Array, page = 0) =>
  opened(bytes, (doc) => extractPageText(doc, page).replace(/\s+/g, ' ').trim());

/** The box around the letters of `words` on a page. */
const placeOf = (bytes: Uint8Array, words: string, page = 0) =>
  opened(bytes, (doc) => {
    const letters = readLetters(doc, page).filter(({ text, box }) => text.trim() && box);
    const at = letters.map(({ text }) => text).join('').indexOf(words.replace(/\s/g, ''));
    expect(at, words).toBeGreaterThanOrEqual(0);
    const boxes = letters.slice(at, at + words.replace(/\s/g, '').length).map(({ box }) => box!);
    return {
      left: Math.min(...boxes.map((b) => b.left)),
      right: Math.max(...boxes.map((b) => b.right)),
      bottom: Math.min(...boxes.map((b) => b.bottom)),
      top: Math.max(...boxes.map((b) => b.top)),
    };
  });

describe('translate a PDF', { timeout: 60_000 }, () => {
  beforeAll(async () => {
    await loadFontPackage();
    serveOwnOrigin();
    configureFonts(undefined, 'http://localhost/');
  }, 120_000);
  beforeEach(() => resetFallbackFonts());
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  const paragraph = [
    'The board met on Tuesday to discuss the budget',
    'for next year and agreed to spend more on the',
    'new library.',
  ];

  it('a paragraph is replaced in its box, and its old text is gone from the file', async () => {
    const bytes = await pdfWith((page) => {
      paragraph.forEach((line, i) => page.drawText(line, { x: 50, y: 300 - i * 15 }));
      page.drawText('Another text', { x: 50, y: 200 });
    });
    const { texts, notRead } = await textsIn(bytes);
    expect(texts).toMatchObject([
      { id: 'p1.1', page: 1, text: paragraph.join(' ') },
      { id: 'p1.2', page: 1, text: 'Another text' },
    ]);
    expect(notRead).toEqual([]);
    const french =
      'Le conseil s’est réuni mardi pour discuter du budget de l’année prochaine et a décidé de dépenser davantage.';
    const { bytes: after, overflow, count } = await translated(bytes, 'fr', (_, id) =>
      id === 'p1.1' ? french : undefined,
    );
    expect([overflow, count]).toEqual([[], 1]);
    expect(await pageText(after)).toBe(`Another text ${french}`);
    const [before, box] = [await placeOf(bytes, paragraph.join('')), await placeOf(after, french)];
    expect(box.left).toBeCloseTo(before.left, -1);
    expect(box.right).toBeLessThanOrEqual(before.right + 1);
    expect(box.bottom).toBeGreaterThan(before.bottom - 3);
    expect(await placeOf(after, 'Another text')).toEqual(await placeOf(bytes, 'Another text'));
    const { numbers, object } = await opened(after, (doc) => doc.readForCopy());
    const streams = numbers.map((num) => object(num).stream).filter((s) => s !== undefined);
    expect(streams.some((s) => Buffer.from(s).includes('Tuesday'))).toBe(false);
  });

  it('bold, colour and a link stay with their words, and the link moves with them', async () => {
    const plain = await pdfWith(async (page, pdf) => {
      const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
      page.drawText('Read the ', { x: 50, y: 300 });
      page.drawText('whole report', { x: 102, y: 300, font: bold, color: rgb(1, 0, 0) });
      page.drawText('on our site', { x: 180, y: 300 });
    });
    const bytes = await opened(plain, (doc) => {
      addLink(doc, 0, { left: 101, bottom: 296, right: 176, top: 312 }, { uri: 'https://a.example/' });
      return doc.save();
    });
    expect((await textsIn(bytes)).texts[0]!.text).toBe(
      '<1>Read the </1><2>whole report </2><3>on our site</3>',
    );
    const { bytes: after } = await translated(
      bytes,
      'de',
      () => '<2>Den ganzen Bericht</2><1> gibt es</1><3> auf unserer Seite</3>',
    );
    expect(await pageText(after)).toBe('Den ganzen Bericht gibt es auf unserer Seite');
    const words = await placeOf(after, 'Den ganzen Bericht');
    const [link] = await opened(after, (doc) => readLinks(doc, 0));
    expect(link!.uri).toBe('https://a.example/');
    expect(link!.rect.left).toBeCloseTo(words.left, -0.5);
    expect(link!.rect.right).toBeCloseTo(words.right, -0.5);
    const read = await textsIn(after);
    expect(read.texts[0]!.runs[0]).toMatchObject({
      text: expect.stringMatching(/^Den ganzen Bericht/),
      look: { bold: true, color: [255, 0, 0, 255] },
      link: true,
    });
  });

  it('numbers beside a translated text stay where they were', async () => {
    // one text object draws the whole row, as many report programs do
    const bytes = await pdfWith((page) =>
      page.drawText('Revenue                    1,250.00', { x: 50, y: 300 }),
    );
    expect((await textsIn(bytes)).texts.map(({ text }) => text)).toEqual(['Revenue']);
    const { bytes: after } = await translated(bytes, 'fr', () => 'Recettes');
    expect(await pageText(after)).toBe('Recettes 1,250.00');
    const [before, now] = [await placeOf(bytes, '1,250.00'), await placeOf(after, '1,250.00')];
    expect(now.left).toBeCloseTo(before.left, 0);
    expect(now.right).toBeCloseTo(before.right, 0);
  });

  it('a longer translation gets smaller, and one that cannot fit is listed', async () => {
    const bytes = await pdfWith((page) => {
      for (const x of [50, 150])
        page.drawRectangle({ x, y: 290, width: 100, height: 24, borderWidth: 1, opacity: 0, borderColor: rgb(0, 0, 0) });
      page.drawText('Total', { x: 55, y: 298 });
      page.drawText('Rest', { x: 155, y: 298 });
    });
    const { bytes: after, overflow } = await translated(bytes, 'de', (text) =>
      text === 'Total' ? 'Gesamtsumme aller' : 'Ein sehr langer Text, der in diese Zelle nie passt',
    );
    const smaller = await placeOf(after, 'Gesamtsumme aller');
    expect(smaller.right).toBeLessThan(150);
    expect(smaller.top - smaller.bottom).toBeLessThan(12);
    expect(overflow.map(({ text }) => text)).toEqual(['Rest']);
  });

  it('Arabic is drawn from the right', async () => {
    const bytes = await pdfWith((page) =>
      paragraph.forEach((line, i) => page.drawText(line, { x: 50, y: 300 - i * 15 })),
    );
    const arabic = 'اجتمع المجلس يوم الثلاثاء لمناقشة ميزانية العام المقبل وقرر إنفاق المزيد على المكتبة الجديدة في وسط المدينة القديمة';
    const { bytes: after } = await translated(bytes, 'ar', () => arabic);
    const read = await textsIn(after);
    expect(read.texts.map(({ text }) => text)).toEqual([arabic]);
    const { right } = await placeOf(bytes, paragraph[0]!);
    const edges = await opened(after, (doc) => readLetters(doc, 0).map(({ box }) => box!.right));
    expect(Math.max(...edges)).toBeCloseTo(right, -1);
  });

  it('text in a form that two pages share is translated on both', async () => {
    const header = await pdfWith((page) => page.drawText('Annual report', { x: 10, y: 370 }));
    const bytes = await pdfWith(async (page, pdf) => {
      const [form] = await pdf.embedPdf(header);
      page.drawPage(form!, { x: 20, y: 0 });
      page.drawText('First page', { x: 50, y: 200 });
      const second = pdf.addPage([400, 400]);
      second.drawPage(form!, { x: 20, y: 0 });
    });
    const { bytes: after } = await translated(bytes, 'fr', (text, id) =>
      id.startsWith('p2.') ? undefined : text === 'First page' ? 'Première page' : 'Rapport annuel',
    );
    expect(await pageText(after)).toBe('Rapport annuel Première page');
    expect(await pageText(after, 1)).toBe('Rapport annuel');
  });

  it('rotated text and turned pages keep their direction', async () => {
    const bytes = await pdfWith((page) => {
      page.setRotation(degrees(90));
      page.drawText('Side note', { x: 100, y: 50, rotate: degrees(90) });
      page.drawText('Slanted words', { x: 200, y: 100, rotate: degrees(30) });
    });
    const { bytes: after } = await translated(bytes, 'fr', (text) =>
      text === 'Side note' ? 'Note' : 'Mots',
    );
    const note = await placeOf(after, 'Note');
    expect(note.top - note.bottom).toBeGreaterThan(1.5 * (note.right - note.left));
    expect(note.bottom).toBeCloseTo(50, -0.5);
    const slanted = await placeOf(after, 'Mots');
    expect(slanted.left).toBeCloseTo(200, -1);
    expect(slanted.top - slanted.bottom).toBeGreaterThan(15);
  });

  it('a tagged PDF keeps its structure and gets the language', async () => {
    const { bytes } = await taggedPdf();
    const { texts } = await textsIn(bytes);
    expect(texts.map(({ text }) => text)).toEqual(['A paragraph (/X <</MCID 1>> BDC', 'Label']);
    const { bytes: after } = await translated(bytes, 'fr', (text) =>
      text === 'Label' ? 'Nom' : 'Un paragraphe',
    );
    await opened(after, (doc) => {
      const { m } = doc;
      expect(m.FPDFCatalog_IsTagged(doc.handle)).toBe(true);
      const page = doc.page(0);
      const marked = Array.from({ length: m.FPDFPage_CountObjects(page) }, (_, i) =>
        m.FPDFPage_GetObject(page, i),
      ).filter((object) => m.FPDFPageObj_GetType(object) === 1);
      expect(marked.map((object) => m.FPDFPageObj_GetMarkedContentID(object))).toEqual([0, 3]);
    });
    const pdf = await opened(after, (doc) => doc.readForCopy());
    const root = resolveValue(pdf, get(pdf.trailer, 'Root'))!;
    expect(get(root, 'Lang')).toBeDefined();
    expect(get(root, 'StructTreeRoot')).toBeDefined();
  });

  it('scanned pages are named and stay', async () => {
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    );
    const bytes = await pdfWith(async (page, pdf) => {
      page.drawText('A page of text', { x: 50, y: 300 });
      const scan = pdf.addPage([400, 400]);
      scan.drawImage(await pdf.embedPng(png), { x: 0, y: 0, width: 400, height: 400 });
      scan.drawText('Page 2', { x: 180, y: 10, size: 9 });
    });
    expect((await textsIn(bytes)).notRead).toEqual([1]);
    const { bytes: after } = await translated(bytes, 'fr', (_, id) =>
      id === 'p1.1' ? 'Une page de texte' : undefined,
    );
    expect(await pageText(after, 1)).toBe('Page 2');
  });

  it('pages as Chromium and LibreOffice write them are translated', async () => {
    for (const name of ['chromium-accents.pdf', 'libreoffice-paragraphs.pdf', 'libreoffice-mixed.pdf']) {
      const bytes = fixture(name);
      const { texts } = await textsIn(bytes);
      expect(texts.length, name).toBeGreaterThan(1);
      const { bytes: after, overflow } = await translated(bytes, 'pl', (text) =>
        text.replace(/>([^<]+)</g, (_, words: string) => `>${words.toUpperCase()}<`).replace(/^[^<]+$/, (t) => t.toUpperCase()),
      );
      expect(overflow, name).toEqual([]);
      const squeezed = (text: string) => text.toUpperCase().replace(/\s/g, '');
      expect(squeezed(await pageText(after)), name).toBe(squeezed(await pageText(bytes)));
    }
  });

  it('a signed PDF keeps its signed bytes', async () => {
    const bytes = await pdfWith((page) => page.drawText('Signed text', { x: 50, y: 300 }));
    const { id } = await createSelfSignedId({ name: 'Test', password: 'test', days: 1 });
    const signed = await signDocument(bytes, { id, pageIndex: 0 });
    const { bytes: after } = await translated(signed, 'fr', (text) =>
      text === 'Signed text' ? 'Texte' : undefined,
    );
    expect(after.subarray(0, signed.length)).toEqual(signed);
    expect(await pageText(after)).toContain('Texte');
    const [signature] = await opened(after, (doc) => verifySignatures(doc, after));
    expect(signature).toMatchObject({ intact: true, coversWholeDocument: false });
  });

  it('pdf_texts_write comes first in its batch and refuses wrong marks and ids', async () => {
    const bytes = await pdfWith((page) => page.drawText('Some text', { x: 50, y: 300 }));
    const run = (...ops: object[]) => applyPdfOps(bytes, ops, { readFile: () => new Uint8Array() });
    const write = { op: 'pdf_texts_write', texts: { 'p1.1': 'Texte' }, lang: 'fr' };
    const info = { op: 'pdf_metadata_set', title: 'Titre' };
    for (const [why, ...ops] of [
      [/first in its batch/, info, write],
      [/no text has the id p9\.1/, { ...write, texts: { 'p9.1': 'x' } }],
      [/marks are not those/, { ...write, texts: { 'p1.1': '<9>x</9>' } }],
      [/lang/, { ...write, lang: '' }],
      [/texts\.p1\.1 must be text/, { ...write, texts: { 'p1.1': 5 } }],
    ] as [RegExp, ...object[]][]) {
      const result = await run(...ops);
      expect(!result.ok && result.failure.error).toMatch(why);
    }
    const done = await run(write, info);
    if (!done.ok) throw new Error(done.failure.error);
    expect(await pageText(done.bytes!)).toBe('Texte');
  });

  it('a protected PDF is refused', async () => {
    const bytes = await pdfWith((page) => page.drawText('Secret text', { x: 50, y: 300 }));
    const doc = await PdfDocument.open(await encryptFixture(bytes, '', 'owner'), '');
    expect(readPdfTexts(doc).texts).toHaveLength(1);
    await expect(writePdfTexts(doc, { 'p1.1': 'Texte' }, 'fr')).rejects.toThrow(/password/);
    doc.dispose();
  });
});
