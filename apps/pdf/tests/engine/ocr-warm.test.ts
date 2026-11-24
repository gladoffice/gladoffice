// SPDX-License-Identifier: Apache-2.0
// OCR reuses its workers between runs (docs/spec/editors/pdf.md, OCR).
import { afterEach, expect, it, vi } from 'vitest';
import './helpers/pdfium';
import { PdfDocument } from '@/engine/pdfium/document';
import { rasterizePage } from '@/engine/pdfium/redact';
import type { OcrRenderer } from '@/engine/ocr/rasterClient';
import { makeFixture } from './helpers/fixtures';

const tesseract = vi.hoisted(() => ({ created: 0, terminated: 0 }));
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
  // a page "recognizes" one word filling its top left quarter
  async recognizeBestOrientation(
    _worker: unknown,
    render: (rotation: 0) => Promise<{ width: number; height: number }>,
  ) {
    const { width, height } = await render(0);
    return {
      width,
      height,
      rotation: 0,
      words: [{ text: 'Scan', confidence: 90, x0: 0, y0: 0, x1: width / 2, y1: height / 4 }],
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
  Object.assign(tesseract, { created: 0, terminated: 0 });
  rasterClient.created = 0;
});

async function scannedPage(): Promise<PdfDocument> {
  const doc = await PdfDocument.open(await makeFixture('text'));
  rasterizePage(doc, 0, 72);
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
