// SPDX-License-Identifier: Apache-2.0
// The caller's cap on OCR workers (docs/spec/native-compute.md, Multi-core OCR, In the CLI).
import { expect, it, vi } from 'vitest';
import { prepareOfficePdf } from '@/engine/convert/officeOcr';
import { PdfDocument } from '@/engine/pdfium/document';
import { rasterizePage } from '@/engine/pdfium/redact';
import { runPdfSteps } from '@/headless';
import { makeFixture } from './helpers/fixtures';

const ocrPages = vi.hoisted(() =>
  vi.fn(async (..._args: unknown[]) => ({
    pagesProcessed: 1,
    pagesSkipped: 0,
    pagesFailed: 0,
    words: 0,
  })),
);
vi.mock('@/engine/ocr', () => ({ ocrPages }));

it('pdf_ocr and the Office conversion read on the workers the caller allows', async () => {
  const source = await PdfDocument.open(await makeFixture('text'));
  await rasterizePage(source, 0, 72);
  const scan = source.save();
  source.dispose();
  await prepareOfficePdf(scan, { assets: {}, workers: 3 });
  await runPdfSteps(
    scan,
    [{ step: 'pdf-ocr', options: { languages: ['eng'] } }] as never,
    {
      readFile: () => Promise.reject(new Error('no other file')),
      ocrAssets: async () => ({}),
      ocrWorkers: 4,
    } as never,
  );
  expect(ocrPages.mock.calls.map((call) => (call[2] as { workers?: number }).workers)).toEqual([
    3, 4,
  ]);
});
