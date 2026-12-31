// SPDX-License-Identifier: Apache-2.0
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import { rasterizePage } from '@/engine/pdfium/redact';
import { extractPageText } from '@/engine/pdfium/text';
import { createTextObject, insertObject, generateContent } from '@/engine/pdfium/objects';
import { imagesToPdf } from '@/engine/convert/imagesToPdf';
import { prepareOfficePdf } from '@/engine/convert/officeOcr';
import { ocrPages } from '@/engine/ocr';
import { createBlankDocument } from '@/engine/pdfium/create';
import { makeFixture } from './helpers/fixtures';

const assets = { langPath: join(process.cwd(), 'assets', 'tessdata'), cacheMethod: 'none' };

it('recognizes a scanned copy without changing the source PDF', async () => {
  const source = await PdfDocument.open(await makeFixture('text'));
  try {
    await rasterizePage(source, 0, 200);
    const bytes = source.save();
    const original = bytes.slice();
    const converted = await prepareOfficePdf(bytes, { assets });
    const result = await PdfDocument.open(converted);
    try {
      expect(extractPageText(result, 0)).toContain('Hello');
      expect(extractPageText(source, 0).trim()).toBe('');
      expect(bytes).toEqual(original);
    } finally {
      result.dispose();
    }
  } finally {
    source.dispose();
  }
}, 120_000);

it('leaves even short existing text and blank pages unchanged', async () => {
  const source = await PdfDocument.open(await makeFixture('text'));
  try {
    await rasterizePage(source, 0, 150);
    const text = createTextObject(
      source,
      'Hi',
      { font: 'Helvetica', size: 24, color: { r: 0, g: 0, b: 0, a: 255 } },
      { x: 72, y: 700, anchor: 'left' },
    );
    insertObject(source, 0, text);
    generateContent(source, 0);
    for (const bytes of [source.save(), await makeFixture('blank'), await makeFixture('rect')]) {
      // An unavailable model path must never be accessed on these pages.
      expect(await prepareOfficePdf(bytes, { assets: { langPath: '/unavailable' } })).toBe(bytes);
    }
  } finally {
    source.dispose();
  }
});

it('a page that is only a photo keeps it, whatever letters OCR reads into it', async () => {
  // strokes at random on paper, as twigs or grass in a photo
  const [width, height] = [1200, 800];
  const rgba = new Uint8Array(width * height * 4).fill(255);
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let stroke = 0; stroke < 260; stroke++) {
    let [x, y, turn] = [random() * width, random() * height, random() * 7];
    for (let step = 0; step < 60; step++) {
      turn += (random() - 0.5) * 0.5;
      x += Math.cos(turn);
      y += Math.sin(turn);
      for (let dot = 0; dot < 9; dot++) {
        const at = (Math.floor(y) + Math.floor(dot / 3)) * width + Math.floor(x) + (dot % 3);
        if (at >= 0 && at < width * height) rgba.fill(40, at * 4, at * 4 + 3);
      }
    }
  }
  const bytes = await imagesToPdf([{ rgba, width, height }], { pageSize: 'a4' });
  const read = await PdfDocument.open(bytes);
  try {
    expect((await ocrPages(read, [0], { assets })).words).toBeGreaterThan(5);
  } finally {
    read.dispose();
  }
  expect(await prepareOfficePdf(bytes, { assets })).toBe(bytes);
}, 240_000);

/** the large model, which answers `lines` of words, each word `size` of the page */
const largeReading = (lines: string[][], [w, h]: [number, number]) => ({
  langPath: '/unavailable',
  large: async () => ({
    turn: async () => 0 as const,
    recognize: async (png: Uint8Array) => {
      const header = new DataView(png.buffer, png.byteOffset);
      const [width, height] = [header.getUint32(16), header.getUint32(20)];
      return {
        blocks: [
          {
            paragraphs: [
              {
                lines: lines.map((line, row) => ({
                  words: line.map((text, i) => {
                    const [x0, y0] = [(0.1 + i * w * 1.2) * width, (0.1 + row * h * 1.5) * height];
                    const bbox = { x0, y0, x1: x0 + w * width, y1: y0 + h * height };
                    return { text, confidence: 96, bbox };
                  }),
                })),
              },
            ],
          },
        ],
      };
    },
    terminate() {},
  }),
});

it('a photo of a sign keeps its picture though the large model reads the sign well', async () => {
  const [width, height] = [600, 800];
  const rgba = new Uint8Array(width * height * 4).fill(255);
  for (let y = 100; y < 700; y++) rgba.fill(90, (y * width + 80) * 4, (y * width + 520) * 4);
  const photo = await imagesToPdf([{ rgba, width, height }], { pageSize: 'a4' });
  const sign = largeReading(
    [['STATION'], ['ROAD'], ['PRIVATE'], ['PARKING'], ['ONLY']],
    [0.5, 0.08],
  );
  expect(await prepareOfficePdf(photo, { assets: sign })).toBe(photo);

  const line = ['Every', 'printed', 'page', 'holds', 'several', 'words'];
  const page = largeReading(Array<string[]>(12).fill(line), [0.1, 0.015]);
  const converted = await PdfDocument.open(await prepareOfficePdf(photo, { assets: page }));
  try {
    expect(extractPageText(converted, 0)).toContain('printed');
  } finally {
    converted.dispose();
  }
}, 120_000);

it('keeps image content when OCR finds no words', async () => {
  const source = await PdfDocument.open(await createBlankDocument(1, { width: 150, height: 100 }));
  try {
    await rasterizePage(source, 0, 72);
    const bytes = source.save();
    expect(await prepareOfficePdf(bytes, { assets })).toBe(bytes);
  } finally {
    source.dispose();
  }
}, 120_000);
