// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi, afterEach } from 'vitest';
import './helpers/pdfium';
import {
  setCjkFontSource,
  setFallbackFontSource,
  setCjkRegion,
  setRareHanFontSource,
  setRegionalFontSource,
} from '@/engine/text/config';
import { ensureFontsForText, fallbackFontFor } from '@/engine/fonts/fallback';
import { openForEditing, readPage, serialize } from '@/engine/text/session';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { InsertTextCommand } from '@/engine/text/commands/InsertTextCommand';
import { collectMemberPtrs, emitTextLine } from '@/engine/text/commands/editTextHelpers';
import { objOriginX } from '@/engine/text/commands/partialEdit';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import { addInvisibleText } from '@/engine/ocr/textLayer';
import { renderPage } from '@/engine/pdfium/render';
import { addHeaderFooter } from '@/engine/pdfium/decorations';
import { makeFixture } from './helpers/fixtures';
import { documentStore } from '@/app/stores/documentStore';

const cjk = new Uint8Array(readFileSync('tests/fixtures/fonts/NotoSansSC-Test.ttf'));
const latin = new Uint8Array(readFileSync('assets/fonts/NotoSans-Regular.ttf'));

beforeEach(() => {
  setCjkRegion('SC');
  setFallbackFontSource({ bytes: latin });
  setCjkFontSource({ bytes: cjk });
  setRareHanFontSource({
    bytes: new Uint8Array(readFileSync('tests/fixtures/fonts/RareHan-Test.ttf')),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  setCjkRegion('SC');
});

describe('Chinese/Japanese fonts', () => {
  it('uses the selected regional glyph program', async () => {
    for (const region of ['TC', 'JP'] as const) {
      setRegionalFontSource(region, {
        bytes: new Uint8Array(readFileSync(`tests/fixtures/fonts/NotoSans${region}-Test.ttf`)),
      });
      setCjkRegion(region);
      await ensureFontsForText('骨');
      expect(fallbackFontFor('骨')?.family).toBe(`Noto Sans ${region}`);
    }
  });

  it('preserves supplementary Han characters beside ordinary Han in editing, decorations and OCR', async () => {
    const text = '中𠀀𠮷文';
    await ensureFontsForText(text);
    const session = await openForEditing(await makeFixture('text'));
    readPage(session.store, 0);
    session.store.dispatch(new InsertTextCommand({ pageIndex: 0, x: 50, y: 500, text }));
    const check = async (expected: boolean) => {
      const reopened = await PdfDocument.open(await serialize(session.doc));
      expect(extractPageText(reopened, 0).includes(text)).toBe(expected);
      reopened.dispose();
    };
    await check(true);
    session.store.undo();
    await check(false);
    session.store.redo();
    await check(true);
    session.store.clearDocument();
    session.pdf.dispose();
    const doc = await PdfDocument.open(await makeFixture('text'));
    await addHeaderFooter(doc, {
      header: { center: text },
      footer: {},
      margin: 30,
      pages: [0],
      style: { font: 'Helvetica', size: 12, color: { r: 0, g: 0, b: 0, a: 255 } },
    });
    const before = renderPage(doc, 0, { scale: 0.2 });
    expect(
      addInvisibleText(doc, 0, [{ text, confidence: 99, x0: 50, y0: 100, x1: 150, y1: 120 }], {
        width: 595,
        height: 842,
      }),
    ).toBe(1);
    const reopened = await PdfDocument.open(doc.save());
    expect(extractPageText(reopened, 0).split(text)).toHaveLength(3);
    expect(renderPage(reopened, 0, { scale: 0.2 }).data).toEqual(before.data);
    reopened.dispose();
    doc.dispose();
  });
  it('keeps covered characters in their source face inside a mixed word', async () => {
    const session = await openForEditing(
      new Uint8Array(readFileSync('tests/fixtures/subset-fonts.pdf')),
    );
    readPage(session.store, 0);
    const page = session.doc.page(0);
    const run = page.runs.find((r) => r.text.includes('lazy dog'))!;
    const font = session.doc.module.FPDFTextObj_GetFont(collectMemberPtrs(run)[0]!);
    expect(font).toBeGreaterThan(0);
    await ensureFontsForText('a中b');
    const ptrs = emitTextLine({
      doc: session.doc,
      page,
      originalFontPtr: font,
      originalFontSubset: true,
      text: 'a中b',
      x: 50,
      y: 450,
      fontSize: 12,
      fill: { r: 0, g: 0, b: 0, a: 255 },
    });
    expect(ptrs).toHaveLength(3);
    expect(session.doc.module.FPDFTextObj_GetFont(ptrs[0]!)).toBe(font);
    expect(session.doc.module.FPDFTextObj_GetFont(ptrs[1]!)).not.toBe(font);
    expect(session.doc.module.FPDFTextObj_GetFont(ptrs[2]!)).toBe(font);
    page.markNeedsGenerate();
    const reopened = await PdfDocument.open(await serialize(session.doc));
    expect(extractPageText(reopened, 0)).toContain('a中b');
    reopened.dispose();
    session.store.clearDocument();
    session.pdf.dispose();
  });
  it('loads on demand, coalesces downloads, and retries a failed download', async () => {
    setCjkFontSource({ url: 'https://fonts.test/cjk.ttf' });
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockImplementation(() => Promise.resolve(new Response(cjk.slice().buffer)));
    vi.stubGlobal('fetch', fetch);
    await ensureFontsForText('Hello');
    expect(fetch).not.toHaveBeenCalled();
    await expect(ensureFontsForText('中文')).rejects.toThrow('could not be loaded');
    expect(fallbackFontFor('中文')).toBeNull();
    await Promise.all([ensureFontsForText('中文'), ensureFontsForText('日本語')]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fallbackFontFor('中文')?.family).toBe('Noto Sans SC');
  });

  it('an offline Latin fallback fails with the download message', async () => {
    setFallbackFontSource({ url: 'https://fonts.test/latin.ttf' });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    );
    await expect(ensureFontsForText('Привет')).rejects.toMatchObject({
      reason: 'download',
      characters: 'Привет',
    });
  });

  it('fallback subsets start afresh for each opened document', async () => {
    await ensureFontsForText('Жук');
    expect(fallbackFontFor('Ж')).not.toBeNull();
    const store = documentStore.getState();
    try {
      await store.openBytes({ name: 'next.pdf', bytes: await makeFixture('text') });
      expect(fallbackFontFor('Ж')).toBeNull();
      await ensureFontsForText('Дом');
      expect(fallbackFontFor('Д')?.coverage.has('Ж'.codePointAt(0)!)).toBe(false);
    } finally {
      store.close();
    }
  });

  it('edits a Latin subset font to mixed Chinese text, saves, undoes and redoes', async () => {
    const session = await openForEditing(
      new Uint8Array(readFileSync('tests/fixtures/subset-fonts.pdf')),
    );
    const run = readPage(session.store, 0).runs.find((r) => r.text.includes('lazy dog'))!;
    const nextText = run.text.replace('dog', '中文');
    await ensureFontsForText(nextText);
    session.store.dispatch(new EditTextCommand({ pageIndex: 0, runId: run.id, nextText }));
    let reopened = await PdfDocument.open(await serialize(session.doc));
    expect(extractPageText(reopened, 0)).toContain('lazy 中文');
    reopened.dispose();
    session.store.undo();
    expect(session.store.getState().pages[0]!.runs.find((r) => r.id === run.id)?.text).toBe(
      run.text,
    );
    session.store.redo();
    reopened = await PdfDocument.open(await serialize(session.doc));
    expect(extractPageText(reopened, 0)).toContain('lazy 中文');
    reopened.dispose();
    session.store.clearDocument();
    session.pdf.dispose();
  });

  it('a full-width stop typed into a line takes its whole square, not only its ink', async () => {
    const made = await openForEditing(await makeFixture('text'));
    readPage(made.store, 0);
    await ensureFontsForText('中文。日本');
    made.store.dispatch(new InsertTextCommand({ pageIndex: 0, x: 50, y: 500, text: '中文。' }));
    const bytes = await serialize(made.doc);
    made.store.clearDocument();
    made.pdf.dispose();

    const session = await openForEditing(bytes);
    const { id } = readPage(session.store, 0).runs.find((r) => r.text === '中文。')!;
    const run = () => session.doc.page(0).runs.find((r) => r.id === id)!;
    for (const ch of '日。本') {
      const nextText = run().text + ch;
      session.store.dispatch(new EditTextCommand({ pageIndex: 0, runId: id, nextText }));
    }
    const starts = collectMemberPtrs(run()).map((ptr) =>
      Math.round(objOriginX(session.doc.module, ptr)!),
    );
    // 12 pt each
    expect(starts).toEqual([50, 86, 98, 110]);
    session.store.clearDocument();
    session.pdf.dispose();
  });

  it('inserts Chinese and Japanese text that survives reopening', async () => {
    const session = await openForEditing(await makeFixture('text'));
    readPage(session.store, 0);
    const text = '你好世界 日本語こんにちは 文⽂';
    await ensureFontsForText(text);
    session.store.dispatch(new InsertTextCommand({ pageIndex: 0, x: 50, y: 500, text }));
    const reopened = await PdfDocument.open(await serialize(session.doc));
    expect(extractPageText(reopened, 0)).toContain(text);
    reopened.dispose();
    session.store.clearDocument();
    session.pdf.dispose();
  });

  it('preserves Chinese OCR words as invisible, searchable text after saving', async () => {
    const doc = await PdfDocument.open(await makeFixture('text'));
    const before = renderPage(doc, 0, { scale: 0.5 });
    await ensureFontsForText('中文测试');
    expect(
      addInvisibleText(
        doc,
        0,
        [
          { text: '中文', confidence: 99, x0: 50, y0: 100, x1: 90, y1: 120 },
          { text: '测试', confidence: 99, x0: 100, y0: 100, x1: 140, y1: 120 },
        ],
        { width: 595, height: 842 },
      ),
    ).toBe(2);
    const reopened = await PdfDocument.open(doc.save());
    expect(extractPageText(reopened, 0)).toContain('中文');
    expect(extractPageText(reopened, 0)).toContain('测试');
    expect(renderPage(reopened, 0, { scale: 0.5 }).data).toEqual(before.data);
    reopened.dispose();
    doc.dispose();
  });

  it('loads the font for Chinese filenames expanded in a header', async () => {
    const doc = await PdfDocument.open(await makeFixture('text'));
    await addHeaderFooter(doc, {
      header: { left: '{file}' },
      footer: {},
      file: '中文.pdf',
      margin: 30,
      pages: [0],
      style: { font: 'Helvetica', size: 12, color: { r: 0, g: 0, b: 0, a: 255 } },
    });
    const reopened = await PdfDocument.open(doc.save());
    expect(extractPageText(reopened, 0)).toContain('中文.pdf');
    reopened.dispose();
    doc.dispose();
  });
});
