// SPDX-License-Identifier: Apache-2.0
// A batch recipe's PDF steps on real files (docs/spec/conversions.md, 10.9).
import { expect, it, vi } from 'vitest';
import { completeStep, type RecipeStep } from '@gladoffice/platform/recipes';
import { runPdfSteps, type PdfRecipeEnv } from '@/headless/recipe';
import * as headless from '@/headless/apply';
import { PdfDocument } from '@/engine/pdfium/document';
import { readMetadata, writeMetadata } from '@/engine/pdfium/metadata';
import { createImageObject, generateContent, insertObject } from '@/engine/pdfium/objects';
import { createBlankDocument } from '@/engine/pdfium/create';
import { renderPage } from '@/engine/pdfium/render';
import { extractPageText } from '@/engine/pdfium/text';
import { numberedPages } from './helpers/page-tools';

const LOGO = 'data:image/png;base64,iVBORw0KGgo=';
// a black logo, twice as wide as high
const pixels = new Uint8Array(40 * 20 * 4).map((_, i) => (i % 4 === 3 ? 255 : 0));
const env: PdfRecipeEnv = { logo: async () => ({ rgba: pixels, width: 40, height: 20 }) };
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

/** the page's marks: the box of what is not white, as shares of the page, and its area */
async function inked(options: object) {
  const blank = await createBlankDocument(1);
  const { bytes } = await runPdfSteps(blank, [step('pdf-watermark', options)], env);
  const doc = await PdfDocument.open(bytes);
  const { data, width, height } = renderPage(doc, 0, { scale: 1 });
  const objects = doc.m.FPDFPage_CountObjects(doc.page(0));
  doc.dispose();
  const box = { left: 1, right: 0, top: 1, bottom: 0 };
  let count = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4]! > 250) continue;
      count++;
      box.left = Math.min(box.left, x / width);
      box.right = Math.max(box.right, x / width);
      box.top = Math.min(box.top, y / height);
      box.bottom = Math.max(box.bottom, y / height);
    }
  return { ...box, count, objects };
}

it('a PDF watermark takes a logo, stands at its place and tiles the page', async () => {
  const logo = { mark: 'logo', logo: LOGO, scale: 20, angle: 0, opacity: 100 };
  const corner = await inked({ ...logo, position: 'bottom-right' });
  expect(corner.right - corner.left).toBeCloseTo(0.2, 1);
  expect(corner.right).toBeCloseTo(0.97, 1);
  expect(corner.left).toBeGreaterThan(0.7);
  expect(corner.top).toBeGreaterThan(0.85);
  expect(corner.bottom).toBeLessThan(0.99);

  const middle = await inked({ ...logo, position: 'left' });
  expect(middle.left).toBeLessThan(0.05);
  expect((middle.top + middle.bottom) / 2).toBeCloseTo(0.5, 1);

  // the longest mark there is keeps to the margin, turned or not
  const long = { text: 'CONFIDENTIAL '.repeat(8), size: 144, opacity: 100, angle: 30 };
  const top = await inked({ ...long, position: 'top' });
  expect(top.top).toBeGreaterThan(0.01);
  expect(top.left).toBeGreaterThan(0.01);
  expect(top.right).toBeLessThan(0.99);
  expect(top.bottom).toBeLessThan(0.7);

  const tiles = await inked({ ...logo, position: 'tile' });
  expect(tiles.objects).toBe(12);
  expect(tiles.count).toBeGreaterThan(corner.count * 11);
});

it('a file of more than 1,000 pages gets its watermark on every page', async () => {
  const long = await createBlankDocument(1001);
  const logo = step('pdf-watermark', { mark: 'logo', logo: LOGO });
  const { bytes } = await runPdfSteps(long, [logo], env);
  const doc = await PdfDocument.open(bytes);
  expect(doc.m.FPDFPage_CountObjects(doc.page(1000))).toBe(1);
  doc.dispose();
});

it('a logo that cannot be read names its step', async () => {
  const failing = { ...env, logo: () => Promise.reject(new Error('no picture')) };
  const steps = [step('pdf-compress'), step('pdf-watermark', { mark: 'logo', logo: LOGO })];
  await expect(runPdfSteps(await sample(), steps, failing)).rejects.toThrow(
    'cannot read the logo of step 2: no picture',
  );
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
