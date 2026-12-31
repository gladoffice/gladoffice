// SPDX-License-Identifier: Apache-2.0
// A batch recipe's PDF steps on real files (docs/spec/conversions.md, 10.9).
import { expect, it, vi } from 'vitest';
import { completeStep, type RecipeStep } from '@gladoffice/platform/recipes';
import { runPdfSteps } from '@/headless/recipe';
import * as headless from '@/headless/apply';
import type { PdfApplyEnv } from '@/headless/apply';
import { PdfDocument } from '@/engine/pdfium/document';
import { readMetadata, writeMetadata } from '@/engine/pdfium/metadata';
import { createImageObject, generateContent, insertObject } from '@/engine/pdfium/objects';
import { extractPageText } from '@/engine/pdfium/text';
import { numberedPages } from './helpers/page-tools';

const env: PdfApplyEnv = { readFile: () => new Uint8Array() };
const step = (name: RecipeStep['step'], options = {}) => completeStep(name, options);
const mark = step('pdf-watermark', { text: 'CONFIDENTIAL', angle: 0 });

/** two pages with a large picture on the first, and a title */
async function sample(): Promise<Uint8Array> {
  const doc = await PdfDocument.open(await numberedPages(2));
  const side = 600;
  const rgba = new Uint8Array(side * side * 4).map((_, i) =>
    i % 4 === 3 ? 255 : (i * i * 31) >> 7,
  );
  insertObject(
    doc,
    0,
    createImageObject(doc, 0, { rgba, width: side, height: side }, 9, 9, 72, 72),
  );
  generateContent(doc, 0);
  writeMetadata(doc, { title: 'Quarterly report' });
  const bytes = doc.save();
  doc.dispose();
  return bytes;
}

async function read(bytes: Uint8Array) {
  const doc = await PdfDocument.open(bytes);
  const texts = Array.from({ length: doc.pageCount }, (_, i) => extractPageText(doc, i));
  const { title } = readMetadata(doc);
  doc.dispose();
  return { text: JSON.stringify(texts), pages: texts.length, title };
}

it('each PDF step changes a real file', async () => {
  const input = await sample();
  const marked = await runPdfSteps(input, [mark], env);
  expect((await read(marked.bytes)).text.match(/CONFIDENTIAL/g)).toHaveLength(2);

  const encodeJpeg = vi.fn(async () => null);
  const small = await runPdfSteps(input, [step('pdf-compress')], { ...env, encodeJpeg });
  expect(encodeJpeg).toHaveBeenCalled();
  expect(small.bytes.length).toBeLessThan(input.length);

  expect((await read(input)).title).toBe('Quarterly report');
  const clean = await read((await runPdfSteps(input, [step('pdf-clean')], env)).bytes);
  expect(clean).toMatchObject({ pages: 2 });
  expect(clean.title || '').toBe('');

  // every page has text: recognition has nothing to do and the file stays as it was
  const ocr = await runPdfSteps(marked.bytes, [step('pdf-ocr')], { ...env, ocrAssets: vi.fn() });
  expect(ocr.bytes).toBe(marked.bytes);
});

it('the steps of a PDF run in one batch', async () => {
  const apply = vi.spyOn(headless, 'applyPdfOps');
  const steps = [mark, step('pdf-compress'), step('pdf-clean')];
  const { bytes, notes } = await runPdfSteps(await sample(), steps, env);
  expect(apply).toHaveBeenCalledTimes(1);
  expect(apply.mock.calls[0]![1]).toHaveLength(2);
  expect((await read(bytes)).text).toContain('CONFIDENTIAL');
  for (const note of notes) expect(note).not.toMatch(/^op \d/);
});

it('Cancel stops the steps', async () => {
  const signal = AbortSignal.abort();
  await expect(runPdfSteps(await sample(), [mark], { ...env, signal })).rejects.toThrow();
});
