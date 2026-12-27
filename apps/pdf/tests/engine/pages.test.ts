// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import { readBookmarks, writeBookmarks } from '@/engine/pdfium/bookmarks';
import { addLink, readLinks } from '@/engine/pdfium/links';
import { readMetadata, writeMetadata } from '@/engine/pdfium/metadata';
import { notCopied } from '@/engine/pdfium/not-copied';
import {
  chunkRanges,
  clearCropBox,
  cropPages,
  deletePages,
  duplicatePages,
  extractPageRanges,
  extractPages,
  getPageBoxes,
  importFilePages,
  insertBlankPage,
  parsePageRanges,
  replacePages,
  rotatePages,
  setCropBox,
  splitByRanges,
} from '@/engine/pdfium/pages';
import { buildClassicPdf } from './text/pdfFixtures';
import { makeFixture } from './helpers/fixtures';
import { getPdfium } from '@/engine/pdfium/module';
import { saveDocumentBytes } from './helpers/fixtures';

/** Pages of distinct widths 100, 200, 300 … so order is observable. */
async function distinctPages(n: number): Promise<Uint8Array> {
  const m = await getPdfium();
  const doc = m.FPDF_CreateNewDocument();
  for (let i = 0; i < n; i++) {
    const p = m.FPDFPage_New(doc, i, 100 * (i + 1), 500);
    m.FPDF_ClosePage(p);
  }
  const bytes = saveDocumentBytes(m, doc);
  m.FPDF_CloseDocument(doc);
  return bytes;
}

const widths = (doc: PdfDocument) => doc.allPageInfos().map((p) => Math.round(p.width));

describe('page operations', () => {
  it('inserts a blank page', async () => {
    const doc = await PdfDocument.open(await distinctPages(2));
    insertBlankPage(doc, 1, { width: 400, height: 400 });
    expect(widths(doc)).toEqual([100, 400, 200]);
    const saved = doc.save();
    doc.dispose();
    const re = await PdfDocument.open(saved);
    expect(widths(re)).toEqual([100, 400, 200]);
    re.dispose();
  });

  it('deletes pages and refuses to empty the document', async () => {
    const doc = await PdfDocument.open(await distinctPages(4));
    deletePages(doc, [0, 2]);
    expect(widths(doc)).toEqual([200, 400]);
    expect(() => deletePages(doc, [0, 1])).toThrow();
    doc.dispose();
  });

  it('rotates pages relatively', async () => {
    const doc = await PdfDocument.open(await distinctPages(2));
    rotatePages(doc, [1], 1);
    rotatePages(doc, [1], 1);
    expect(doc.pageInfo(1).rotation).toBe(2);
    rotatePages(doc, [1], -3);
    expect(doc.pageInfo(1).rotation).toBe(3);
    expect(doc.pageInfo(0).rotation).toBe(0);
    doc.dispose();
  });

  it('adding pages keeps the original producer', async () => {
    const source = await distinctPages(1);
    for (const producer of ['Studio Ω', '']) {
      const doc = await PdfDocument.open(source);
      writeMetadata(doc, { producer, title: 'Plans' });
      await importFilePages(doc, source, 1);
      const saved = await PdfDocument.open(doc.save());
      doc.dispose();
      expect(readMetadata(saved)).toMatchObject({ producer, title: 'Plans' });
      saved.dispose();
    }
  });

  it('imports, replaces and extracts pages', async () => {
    const doc = await PdfDocument.open(await distinctPages(2));
    const inserted = await importFilePages(doc, await makeFixture('two-pages'), 2);
    expect(inserted).toBe(2);
    expect(widths(doc)).toEqual([100, 200, 595, 842]);
    await replacePages(doc, [0], await distinctPages(3), [2]);
    expect(widths(doc)).toEqual([300, 200, 595, 842]);
    const extracted = await extractPages(doc, [3, 1]);
    const ex = await PdfDocument.open(extracted);
    expect(widths(ex)).toEqual([842, 200]);
    ex.dispose();
    doc.dispose();
  });

  it('bookmarks and links to a replaced page open the page in its place', async () => {
    const doc = await PdfDocument.open(await distinctPages(5));
    const leaf = (title: string, pageIndex: number) => ({ title, pageIndex, y: 400, children: [] });
    writeBookmarks(doc, [{ ...leaf('One', 0), children: [leaf('Two', 1)] }, leaf('Four', 3)]);
    const rect = { left: 10, bottom: 10, right: 50, top: 50 };
    for (const pageIndex of [0, 1, 2, 3, 4]) addLink(doc, 0, rect, { pageIndex, y: 300 });
    addLink(doc, 4, rect, { pageIndex: 3 });
    // two pages for the second, the third and the fourth
    await replacePages(doc, [3, 1, 2], await distinctPages(7), [5, 6]);
    const saved = await PdfDocument.open(doc.save());
    doc.dispose();
    expect(widths(saved)).toEqual([100, 600, 700, 500]);
    expect(readBookmarks(saved)).toEqual([
      { ...leaf('One', 0), children: [leaf('Two', 1)] },
      leaf('Four', 2),
    ]);
    const targets = (page: number) => readLinks(saved, page).map((link) => link.pageIndex);
    expect([targets(0), targets(3)]).toEqual([[0, 1, 2, 2, 3], [2]]);
    saved.dispose();
  });

  it('links as Word writes them, with /Dest, open the page in the place of a replaced one', async () => {
    const dests = ['[4 0 R /XYZ 0 88 0]', '(taken)', '/old', '[5 0 R /Fit]', '[4 0 R /XYZ 0 77 0]'];
    const bytes = buildClassicPdf(
      [
        {
          num: 1,
          body: '<< /Type /Catalog /Pages 2 0 R /Names << /Dests << /Names [(taken) [4 0 R /XYZ 0 150 0]] >> >> /Dests << /old [4 0 R /FitH 120] >> >>',
        },
        {
          num: 2,
          body: '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 /MediaBox [0 0 300 200] >>',
        },
        {
          num: 3,
          body: `<< /Type /Page /Parent 2 0 R /Annots [${dests.map((_, i) => `${10 + i} 0 R`).join(' ')}] >>`,
        },
        { num: 4, body: '<< /Type /Page /Parent 2 0 R >>' },
        { num: 5, body: '<< /Type /Page /Parent 2 0 R >>' },
        ...dests.map((dest, i) => ({
          num: 10 + i,
          body: `<< /Type /Annot /Subtype /Link /Rect [10 ${20 * i} 90 ${20 * i + 15}] /Dest ${dest} >>`,
        })),
      ],
      1,
    );
    let doc = await PdfDocument.open(bytes);
    const targets = () => readLinks(doc, 0).map((link) => link.pageIndex);
    for (const width of [100, 200]) {
      await replacePages(doc, [1], await distinctPages(2), [width / 100 - 1]);
      expect(targets()).toEqual([1, 1, 1, 2, 1]);
      const saved = doc.save();
      doc.dispose();
      doc = await PdfDocument.open(saved);
      expect(widths(doc)).toEqual([300, width, 300]);
      expect(targets()).toEqual([1, 1, 1, 2, 1]);
    }
    // the names of a file added later may be the same ones
    await importFilePages(doc, doc.save(), 3);
    expect(readLinks(doc, 3).map((link) => link.pageIndex)).toEqual([4, 4, 4, 5, 4]);
    expect(targets()).toEqual([1, 1, 1, 2, 1]);
    doc.dispose();
  });

  it('extracted pages keep their bookmarks, under the titles above them', async () => {
    const doc = await PdfDocument.open(await distinctPages(4));
    const leaf = (title: string, pageIndex: number) => ({ title, pageIndex, y: 400, children: [] });
    writeBookmarks(doc, [
      { ...leaf('One', 0), children: [leaf('Two', 1), leaf('Three', 2)] },
      { title: 'Site', pageIndex: null, uri: 'https://example.com/', children: [] },
      { title: 'Part', pageIndex: null, children: [leaf('Four', 3)] },
    ]);
    const [two, last, none] = await Promise.all(
      (await extractPageRanges(doc, [[2, 0], [3], [1]])).map(async (bytes) => {
        const part = await PdfDocument.open(bytes);
        const list = readBookmarks(part);
        part.dispose();
        return list;
      }),
    );
    expect(two).toEqual([{ ...leaf('One', 1), children: [leaf('Three', 0)] }]);
    expect(last).toEqual([{ title: 'Part', pageIndex: null, children: [leaf('Four', 0)] }]);
    expect(none).toEqual([{ title: 'One', pageIndex: null, children: [leaf('Two', 0)] }]);
    expect(notCopied(doc)).toEqual(['bookmarks']);
    writeBookmarks(doc, [leaf('One', 0)]);
    expect(notCopied(doc)).toEqual([]);
    doc.dispose();
  });

  it('bookmarks of added files start no program, a range brings no web link, and one that fits a width keeps its height', async () => {
    const page = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 700] >>';
    const uri = (to: string) => `/A << /S /URI /URI (${to}) >>`;
    const book = buildClassicPdf(
      [
        { num: 1, body: '<< /Type /Catalog /Pages 2 0 R /Outlines 5 0 R >>' },
        { num: 2, body: '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>' },
        { num: 3, body: page },
        { num: 4, body: page },
        { num: 5, body: '<< /Type /Outlines /First 6 0 R /Last 10 0 R /Count 5 >>' },
        {
          num: 6,
          body: '<< /Title (Run) /Parent 5 0 R /Next 8 0 R /First 7 0 R /Last 7 0 R /Count 1 /A << /S /Launch /F (a.exe) >> >>',
        },
        { num: 7, body: '<< /Title (Width) /Parent 6 0 R /Dest [4 0 R /FitH 320] >>' },
        {
          num: 8,
          body: `<< /Title (Web) /Parent 5 0 R /Prev 6 0 R /Next 10 0 R /First 9 0 R /Last 9 0 R /Count 1 ${uri('https://example.com/')} >>`,
        },
        { num: 9, body: '<< /Title (Area) /Parent 8 0 R /Dest [4 0 R /FitR 10 20 90 210] >>' },
        { num: 10, body: `<< /Title (Odd) /Parent 5 0 R /Prev 8 0 R ${uri('file:///a.exe')} >>` },
      ],
      1,
    );
    const added = async (indices?: number[]) => {
      const doc = await PdfDocument.open(await distinctPages(1));
      await importFilePages(doc, book, 1, indices, undefined, 'some/book.pdf');
      const saved = await PdfDocument.open(doc.save());
      doc.dispose();
      const list = readBookmarks(saved);
      saved.dispose();
      return list;
    };
    const at = (title: string, pageIndex: number, y: number) => ({
      title,
      pageIndex,
      y,
      children: [],
    });
    const title = { pageIndex: null, children: [] };
    expect(await added()).toMatchObject([
      {
        title: 'book',
        pageIndex: 1,
        children: [
          { title: 'Run', pageIndex: null, children: [at('Width', 2, 320)] },
          {
            title: 'Web',
            pageIndex: null,
            uri: 'https://example.com/',
            children: [at('Area', 2, 210)],
          },
          { title: 'Odd', ...title },
        ],
      },
    ]);
    expect(JSON.stringify(await added())).not.toContain('a.exe');
    expect((await added([1]))[0]!.children).toEqual([
      { title: 'Run', pageIndex: null, children: [at('Width', 1, 320)] },
      { title: 'Web', pageIndex: null, children: [at('Area', 1, 210)] },
    ]);
  });

  it('extracted and inserted pages keep their links to each other, to later pages and named places too', async () => {
    const page = '/Type /Page /Parent 2 0 R /MediaBox [0 0 300 500]';
    const link = (target: string) =>
      `<< /Type /Annot /Subtype /Link /Rect [10 10 50 50] /Border [0 0 0] ${target} >>`;
    const links = [
      link('/Dest [6 0 R /XYZ null 400 null]'),
      link('/A << /S /GoTo /D [6 0 R /Fit] >>'),
      link('/Dest /place'),
      link('/Dest [5 0 R /Fit]'),
      link('/A << /S /URI /URI (https://example.com/) >>'),
    ];
    const book = buildClassicPdf(
      [
        { num: 1, body: '<< /Type /Catalog /Pages 2 0 R /Dests << /place [6 0 R /Fit] >> >>' },
        { num: 2, body: '<< /Type /Pages /Kids [3 0 R 5 0 R 6 0 R] /Count 3 >>' },
        { num: 3, body: `<< ${page} /Annots [${links.join(' ')}] >>` },
        { num: 5, body: `<< ${page} >>` },
        { num: 6, body: `<< ${page} /Annots [${link('/Dest [3 0 R /Fit]')}] >>` },
      ],
      1,
    );
    const targets = async (bytes: Uint8Array) => {
      const doc = await PdfDocument.open(bytes);
      const all = Array.from({ length: doc.pageCount }, (_, i) =>
        readLinks(doc, i).map(({ pageIndex, uri }) => uri ?? pageIndex),
      );
      doc.dispose();
      return all;
    };
    const site = 'https://example.com/';
    const doc = await PdfDocument.open(book);
    const forward = [1, 1, 1, undefined, site];
    expect(await targets(await extractPages(doc, [0, 2]))).toEqual([forward, [0]]);
    expect(await targets(await extractPages(doc, [2, 0]))).toEqual([
      [1],
      [0, 0, 0, undefined, site],
    ]);
    doc.dispose();
    const other = await PdfDocument.open(await distinctPages(1));
    await importFilePages(other, book, 1);
    expect(await targets(other.save())).toEqual([[], [3, 3, 3, 2, site], [], [1]]);
    other.dispose();
  });

  it('the copy of a contents page keeps its links, to pages copied with it and to others', async () => {
    const page = '/Type /Page /Parent 2 0 R /MediaBox [0 0 300 500]';
    const link = (target: string) =>
      `<< /Type /Annot /Subtype /Link /Rect [10 10 50 50] /Border [0 0 0] ${target} >>`;
    const links = [
      link('/Dest [4 0 R /XYZ null 400 null]'),
      link('/Dest [5 0 R /XYZ null 300 null]'),
      link('/A << /S /GoTo /D [5 0 R /Fit] >>'),
      link('/Dest /place'),
      link('/Dest [99 0 R /Fit]'),
    ];
    const doc = await PdfDocument.open(
      buildClassicPdf(
        [
          { num: 1, body: '<< /Type /Catalog /Pages 2 0 R /Dests << /place [5 0 R /Fit] >> >>' },
          { num: 2, body: '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>' },
          { num: 3, body: `<< ${page} /Annots [${links.join(' ')}] >>` },
          { num: 4, body: `<< ${page} >>` },
          { num: 5, body: `<< ${page} >>` },
        ],
        1,
      ),
    );
    await duplicatePages(doc, [0, 1]);
    const targets = (of: PdfDocument, i: number) =>
      readLinks(of, i).map(({ pageIndex }) => (pageIndex! >= 0 ? pageIndex : undefined));
    const saved = await PdfDocument.open(doc.save());
    for (const of of [doc, saved]) {
      expect(targets(of, 0)).toEqual([1, 4, 4, 4, undefined]);
      expect(targets(of, 2)).toEqual([3, 4, 4, 4, undefined]);
      of.dispose();
    }
  });

  it('crops pages', async () => {
    const doc = await PdfDocument.open(await distinctPages(1));
    setCropBox(doc, [0], { left: 10, bottom: 20, right: 60, top: 120 });
    expect(getPageBoxes(doc, 0).crop).toEqual({ left: 10, bottom: 20, right: 60, top: 120 });
    const saved = doc.save();
    doc.dispose();
    const re = await PdfDocument.open(saved);
    expect(Math.round(re.pageInfo(0).width)).toBe(50);
    expect(Math.round(re.pageInfo(0).height)).toBe(100);
    re.dispose();
  });

  it('crops a rotated page that inherits its boxes from the page tree', async () => {
    const doc = await PdfDocument.open(
      buildClassicPdf(
        [
          { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
          { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 595 842] >>' },
          { num: 3, body: '<< /Type /Page /Parent 2 0 R /Rotate 90 >>' },
        ],
        1,
      ),
    );
    const size = () => [doc.pageInfo(0).width, doc.pageInfo(0).height].map(Math.round);
    try {
      expect(size()).toEqual([842, 595]);
      clearCropBox(doc, [0]);
      expect(size()).toEqual([842, 595]);
      // the left 50 and the top 100 of the page as displayed
      cropPages(doc, [0], { top: 100, right: 0, bottom: 0, left: 50 });
      expect(size()).toEqual([792, 495]);
      expect(getPageBoxes(doc, 0)).toEqual({
        media: { left: 0, bottom: 0, right: 595, top: 842 },
        crop: { left: 100, bottom: 50, right: 595, top: 842 },
      });
      clearCropBox(doc, [0]);
      expect(size()).toEqual([842, 595]);
    } finally {
      doc.dispose();
    }
  });

  it('parses page ranges', () => {
    expect(parsePageRanges('1-3,5', 6)).toEqual([0, 1, 2, 4]);
    expect(parsePageRanges('4-', 6)).toEqual([3, 4, 5]);
    expect(parsePageRanges('-2', 6)).toEqual([0, 1]);
    expect(parsePageRanges('2,2,1', 6)).toEqual([1, 0]);
    expect(parsePageRanges('7', 6)).toBeNull();
    expect(parsePageRanges('3-1', 6)).toBeNull();
    expect(parsePageRanges('a', 6)).toBeNull();
    expect(chunkRanges(5, 2)).toEqual([[0, 1], [2, 3], [4]]);
  });

  it('splits by page ranges', async () => {
    const parts = await splitByRanges(await distinctPages(3), [[0, 1], [2]]);
    expect(parts).toHaveLength(2);
    const [first, second] = await Promise.all(parts.map((part) => PdfDocument.open(part)));
    expect([widths(first!), widths(second!)]).toEqual([[100, 200], [300]]);
    first!.dispose();
    second!.dispose();
  });
});
