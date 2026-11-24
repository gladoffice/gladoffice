// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest';
import './helpers/pdfium';
import { getPdfium } from '@/engine/pdfium/module';
import { withUtf16 } from '@/engine/pdfium/memory';
import { PdfDocument } from '@/engine/pdfium/document';
import { searchDocument, searchPage, type SearchHit } from '@/engine/pdfium/textsel';
import { saveDocumentBytes } from './helpers/fixtures';

const yields = vi.hoisted(() => ({ count: 0 }));
vi.mock('@gladoffice/platform/yield-to-main', () => ({
  yieldToMain: () => {
    yields.count++;
    return Promise.resolve();
  },
}));

/** `pages` pages, each saying "Hello One True Doc" once. */
async function textPages(pages: number): Promise<PdfDocument> {
  const m = await getPdfium();
  const doc = m.FPDF_CreateNewDocument();
  const font = m.FPDFText_LoadStandardFont(doc, 'Helvetica');
  for (let i = 0; i < pages; i++) {
    const page = m.FPDFPage_New(doc, i, 595, 842);
    const text = m.FPDFPageObj_CreateTextObj(doc, font, 24);
    withUtf16(m, `Hello One True Doc ${i + 1}`, (ptr) => m.FPDFText_SetText(text, ptr));
    m.FPDFPageObj_Transform(text, 1, 0, 0, 1, 72, 700);
    m.FPDFPage_InsertObject(page, text);
    m.FPDFPage_GenerateContent(page);
    m.FPDF_ClosePage(page);
  }
  const bytes = saveDocumentBytes(m, doc);
  m.FPDF_CloseDocument(doc);
  return PdfDocument.open(bytes);
}

let open: PdfDocument | null = null;
afterEach(() => {
  open?.dispose();
  open = null;
  yields.count = 0;
});

describe('searchDocument', () => {
  it('searchDocument gives the thread back between pages and streams the hits', async () => {
    open = await textPages(5);
    const streamed: number[] = [];
    const hits = await searchDocument(
      open,
      'true',
      {},
      {
        onHits: (found) => streamed.push(found.length),
      },
    );
    expect(hits?.map((hit) => hit.pageIndex)).toEqual([0, 1, 2, 3, 4]);
    expect(streamed).toEqual([1, 2, 3, 4, 5]);
    expect(yields.count).toBeGreaterThanOrEqual(4);
  });

  it('searchDocument stops at the next page once aborted', async () => {
    open = await textPages(6);
    const controller = new AbortController();
    const searched: number[] = [];
    const hits = await searchDocument(
      open,
      'true',
      {},
      {
        signal: controller.signal,
        page: (index): SearchHit[] => {
          searched.push(index);
          if (index === 1) controller.abort();
          return [];
        },
      },
    );
    expect(hits).toBeNull();
    expect(searched).toEqual([0, 1]);
  });

  it("searchPage reads a page's text once for all its hits", async () => {
    open = await textPages(1);
    const load = vi.spyOn(open.m, 'FPDFText_LoadPage');
    const hits = searchPage(open, 0, 'o');
    expect(hits).toHaveLength(3);
    expect(hits.every((hit) => hit.rects.length > 0)).toBe(true);
    expect(load).toHaveBeenCalledTimes(1);
  });
});
