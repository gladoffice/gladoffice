// SPDX-License-Identifier: Apache-2.0
// OCR reuses its workers between runs (docs/spec/editors/pdf.md, OCR).
import { afterEach, expect, it, vi } from 'vitest';
import './helpers/pdfium';
import { PdfDocument } from '@/engine/pdfium/document';
import { rasterizePage } from '@/engine/pdfium/redact';
import { insertBlankPages } from '@/engine/pdfium/pages';
import { extractPageText } from '@/engine/pdfium/text';
import { searchPage } from '@/engine/pdfium/textsel';
import type { OcrRenderer } from '@/engine/ocr/rasterClient';
import { makeFixture } from './helpers/fixtures';

const tesseract = vi.hoisted(() => ({
  created: 0,
  terminated: 0,
  readMs: 0,
  log: [] as string[],
}));
vi.mock('@gladoffice/ocr', async (load) => ({
  ...(await load<typeof import('@gladoffice/ocr')>()),
  async createOcrWorker() {
    tesseract.created++;
    return {
      terminate: async () => {
        tesseract.terminated++;
      },
    };
  },
  // a page "recognizes" one word filling its top left quarter: the raster's label, or Scan
  async recognizeBestOrientation(
    _worker: unknown,
    render: (rotation: 0) => Promise<{ width: number; height: number; label?: string }>,
  ) {
    const { width, height, label = 'Scan' } = await render(0);
    if (tesseract.readMs) {
      tesseract.log.push(`read ${label}`);
      await new Promise((done) => setTimeout(done, tesseract.readMs));
      tesseract.log.push(`read ${label} done`);
    }
    return {
      width,
      height,
      rotation: 0,
      words: [{ text: label, confidence: 90, x0: 0, y0: 0, x1: width / 2, y1: height / 4 }],
    };
  },
}));
const rasterClient = vi.hoisted(() => ({ created: 0 }));
vi.mock('@/engine/ocr/rasterClient', async (load) => {
  const own = await load<typeof import('@/engine/ocr/rasterClient')>();
  return {
    ...own,
    createOcrRenderer: (...args: Parameters<typeof own.createOcrRenderer>) => {
      rasterClient.created++;
      return own.createOcrRenderer(...args);
    },
  };
});

afterEach(() => {
  vi.useRealTimers();
  Object.assign(tesseract, { created: 0, terminated: 0, readMs: 0, log: [] });
  rasterClient.created = 0;
});

async function scannedPage(): Promise<PdfDocument> {
  const doc = await PdfDocument.open(await makeFixture('text'));
  await rasterizePage(doc, 0, 72);
  return doc;
}

it('OCR keeps one Tesseract worker between runs and lets it go when idle', async () => {
  const { ocrPages } = await import('@/engine/ocr');
  vi.useFakeTimers();
  for (let run = 0; run < 3; run++) {
    const doc = await scannedPage();
    const result = await ocrPages(doc, [0], { assets: { langPath: '/x' }, keepWorker: true });
    expect(result.pagesProcessed).toBe(1);
    doc.dispose();
  }
  expect(tesseract.created).toBe(1);
  expect(tesseract.terminated).toBe(0);
  // another language set needs its own worker; the old one goes at once
  const doc = await scannedPage();
  await ocrPages(doc, [0], { langs: ['deu'], assets: { langPath: '/x' }, keepWorker: true });
  doc.dispose();
  expect([tesseract.created, tesseract.terminated]).toEqual([2, 1]);
  await vi.advanceTimersByTimeAsync(120_000);
  expect(tesseract.terminated).toBe(2);
});

it("OCR renders through the caller's renderer when given one", async () => {
  const { ocrPages } = await import('@/engine/ocr');
  const doc = await scannedPage();
  const rendered: number[] = [];
  const renderer: OcrRenderer = {
    async render(page) {
      rendered.push(page);
      return { png: new Uint8Array(), width: 595, height: 842 };
    },
    dispose: vi.fn(),
  };
  const result = await ocrPages(doc, [0], { assets: { langPath: '/x' }, renderer });
  expect(result.words).toBe(1);
  expect(rendered).toEqual([0]);
  expect(rasterClient.created).toBe(0);
  // the caller owns its renderer; a run without keepWorker ends its Tesseract worker
  expect(renderer.dispose).not.toHaveBeenCalled();
  expect(tesseract.terminated).toBe(1);
  doc.dispose();
});

async function blankPages(count: number): Promise<PdfDocument> {
  const doc = await PdfDocument.open(await makeFixture('blank'));
  insertBlankPages(doc, 1, count - 1, { width: 595, height: 842 });
  return doc;
}

/** pages that take longer the earlier they are, each labelled with its number */
function labelledRenderer(fail?: number, hang = false): OcrRenderer {
  return {
    async render(page: number) {
      if (hang) await new Promise(() => {});
      await new Promise((done) => setTimeout(done, (8 - page) * 4));
      if (page === fail) throw new Error('unreadable page');
      return { png: new Uint8Array(), width: 595, height: 842, label: `Page${page}` };
    },
    dispose() {},
  };
}

it('OCR recognises pages on several workers and adds the text in page order', async () => {
  const { ocrPages } = await import('@/engine/ocr');
  const doc = await blankPages(6);
  const renderer = labelledRenderer();
  const finished: number[] = [];
  const result = await ocrPages(doc, [0, 1, 2, 3, 4, 5], {
    assets: { langPath: '/x' },
    renderer,
    workers: 3,
    onProgress: (p) => {
      if (p.status === 'page done') finished.push(p.page, p.done);
    },
  });
  expect(result).toMatchObject({ pagesProcessed: 6, pagesFailed: 0, words: 6 });
  expect(tesseract.created).toBe(3);
  // page n of count: pages done in page order, counted one by one
  expect(finished).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6]);
  for (let page = 0; page < 6; page++) expect(extractPageText(doc, page)).toContain(`Page${page}`);
  doc.dispose();

  // a single page uses one worker
  tesseract.created = 0;
  const one = await blankPages(1);
  await ocrPages(one, [0], { assets: { langPath: '/x' }, renderer: labelledRenderer() });
  expect(tesseract.created).toBe(1);
  one.dispose();
});

it('OCR draws the next pages while the workers read, at most one per worker waiting', async () => {
  const { ocrPages } = await import('@/engine/ocr');
  const doc = await blankPages(8);
  tesseract.readMs = 20;
  const renderer: OcrRenderer = {
    async render(page) {
      await new Promise((done) => setTimeout(done, 1));
      tesseract.log.push(`draw Page${page}`);
      return { png: new Uint8Array(), width: 595, height: 842, label: `Page${page}` };
    },
    dispose() {},
  };
  const result = await ocrPages(doc, [0, 1, 2, 3, 4, 5, 6, 7], {
    assets: { langPath: '/x' },
    renderer,
    workers: 2,
  });
  expect(result.pagesProcessed).toBe(8);
  const log = tesseract.log;
  // pages 2 and 3 are drawn while pages 0 and 1 are read
  expect(log.indexOf('draw Page2')).toBeLessThan(log.indexOf('read Page0 done'));
  expect(log.indexOf('draw Page3')).toBeLessThan(log.indexOf('read Page1 done'));
  // every page drawn once, and never more than two drawn pages waiting for a worker
  expect(log.filter((e) => e.startsWith('draw')).sort()).toEqual(
    [0, 1, 2, 3, 4, 5, 6, 7].map((p) => `draw Page${p}`),
  );
  let waiting = 0;
  for (const e of log) {
    if (e.startsWith('draw')) waiting++;
    else if (!e.endsWith('done')) waiting--;
    expect(waiting).toBeLessThanOrEqual(2);
  }
  doc.dispose();
});

it('OCR without a memory figure reads on two workers and draws nothing after Cancel', async () => {
  const { ocrPages } = await import('@/engine/ocr');
  // Node, like Firefox and Safari, has no navigator.deviceMemory
  expect((navigator as { deviceMemory?: number }).deviceMemory).toBeUndefined();
  const doc = await blankPages(8);
  tesseract.readMs = 30;
  const renderer: OcrRenderer = {
    async render(page) {
      tesseract.log.push(`draw Page${page}`);
      await new Promise((done) => setTimeout(done, 2));
      return { png: new Uint8Array(), width: 595, height: 842, label: `Page${page}` };
    },
    dispose() {},
  };
  const controller = new AbortController();
  const run = ocrPages(doc, [0, 1, 2, 3, 4, 5, 6, 7], {
    assets: { langPath: '/x' },
    renderer,
    signal: controller.signal,
  });
  await vi.waitFor(() => expect(tesseract.log).toContain('read Page1'));
  expect(tesseract.created).toBe(2);
  controller.abort(new Error('cancelled'));
  const drawn = tesseract.log.filter((e) => e.startsWith('draw')).length;
  await expect(run).rejects.toThrow('cancelled');
  await new Promise((done) => setTimeout(done, 80));
  expect(tesseract.log.filter((e) => e.startsWith('draw')).length).toBe(drawn);
  doc.dispose();
});

it('OCR keeps the other pages when one page fails', async () => {
  const { ocrPages } = await import('@/engine/ocr');
  const doc = await blankPages(5);
  const result = await ocrPages(doc, [0, 1, 2, 3, 4], {
    assets: { langPath: '/x' },
    renderer: labelledRenderer(2),
    workers: 2,
  });
  expect(result).toMatchObject({ pagesProcessed: 4, pagesFailed: 1, words: 4 });
  // a page that could not be drawn is no fault of its worker: no worker is replaced
  expect(tesseract.created).toBe(2);
  expect(extractPageText(doc, 2).trim()).toBe('');
  for (const page of [0, 1, 3, 4]) expect(extractPageText(doc, page)).toContain(`Page${page}`);
  doc.dispose();

  // no page read: the run fails with the page's error
  const single = await blankPages(1);
  await expect(
    ocrPages(single, [0], { assets: { langPath: '/x' }, renderer: labelledRenderer(0) }),
  ).rejects.toThrow('unreadable page');
  single.dispose();
});

it('cancelling OCR ends every worker', async () => {
  const { ocrPages } = await import('@/engine/ocr');
  const doc = await blankPages(6);
  const controller = new AbortController();
  const run = ocrPages(doc, [0, 1, 2, 3, 4, 5], {
    assets: { langPath: '/x' },
    renderer: labelledRenderer(undefined, true),
    workers: 3,
    keepWorker: true,
    signal: controller.signal,
  });
  await vi.waitFor(() => expect(tesseract.created).toBe(3));
  controller.abort(new Error('cancelled'));
  await expect(run).rejects.toThrow('cancelled');
  await vi.waitFor(() => expect(tesseract.terminated).toBe(3));
  // the next run starts afresh
  await ocrPages(doc, [0], {
    assets: { langPath: '/x' },
    renderer: labelledRenderer(),
    keepWorker: true,
  });
  expect(tesseract.created).toBe(4);
  doc.dispose();
});

it('OCR adds text in scripts the fallback fonts lack, and a page that cannot be written fails alone', async () => {
  const { ocrPages } = await import('@/engine/ocr');
  const words = ['Page', 'محمد', 'שלום', 'กรุงเทพ', '홍길동', '中文', 'Привет'];
  const renderer: OcrRenderer = {
    async render(page) {
      return { png: new Uint8Array(), width: 595, height: 842, label: words[page]! };
    },
    dispose() {},
  };
  const doc = await blankPages(words.length);
  const pages = words.map((_, i) => i);
  // no font is configured here, as without a connection
  const result = await ocrPages(doc, pages, { assets: { langPath: '/x' }, renderer });
  expect(result).toMatchObject({
    pagesProcessed: words.length,
    pagesFailed: 0,
    words: words.length,
  });
  const reopened = await PdfDocument.open(doc.save());
  expect(pages.map((page) => extractPageText(reopened, page).trim())).toEqual(words);
  // the word covers its box: the left half and the top quarter of the page
  const hit = searchPage(reopened, 1, 'محمد')[0]!.rects[0]!;
  expect(hit.left).toBeCloseTo(0, 0);
  expect(hit.right).toBeCloseTo(297.5, 0);
  reopened.dispose();
  doc.dispose();

  const broken = await blankPages(3);
  const load = vi.spyOn(broken.m, 'FPDFText_LoadCidType2Font').mockReturnValue(0);
  const kept = await ocrPages(broken, [0, 1], { assets: { langPath: '/x' }, renderer });
  load.mockRestore();
  expect(kept).toMatchObject({ pagesProcessed: 1, pagesFailed: 1 });
  expect(extractPageText(broken, 0)).toContain('Page');
  broken.dispose();
});
