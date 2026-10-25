// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import { deviceScale, rasterSize, renderPage, renderThumbnail } from '@/engine/pdfium/render';
import { makeFixture } from './helpers/fixtures';

function pixel(bmp: { width: number; data: Uint8ClampedArray }, x: number, y: number) {
  const i = (y * bmp.width + x) * 4;
  return [bmp.data[i], bmp.data[i + 1], bmp.data[i + 2], bmp.data[i + 3]];
}

describe('renderPage', () => {
  it('renders a blank page as white at the requested scale', async () => {
    const doc = await PdfDocument.open(await makeFixture('blank'));
    const bmp = renderPage(doc, 0, { scale: 0.5 });
    expect(bmp.width).toBe(298);
    expect(bmp.height).toBe(421);
    let nonWhite = 0;
    for (let i = 0; i < bmp.data.length; i++) if (bmp.data[i] !== 255) nonWhite++;
    expect(nonWhite).toBe(0);
    doc.dispose();
  });

  it('renders a red rectangle where the fixture put it', async () => {
    const doc = await PdfDocument.open(await makeFixture('rect'));
    const bmp = renderPage(doc, 0, { scale: 1 });
    // Rect spans x 100..200, y 100..150 in PDF space (origin bottom-left).
    const [r, g, b] = pixel(bmp, 150, 842 - 125);
    expect(r).toBeGreaterThan(200);
    expect(g).toBeLessThan(50);
    expect(b).toBeLessThan(50);
    expect(pixel(bmp, 10, 10)).toEqual([255, 255, 255, 255]);
    doc.dispose();
  });

  it('honours rotation and thumbnail width', async () => {
    const doc = await PdfDocument.open(await makeFixture('blank'));
    expect(rasterSize(doc.pageInfo(0), 1, 1)).toEqual({ width: 842, height: 595 });
    const rotated = renderPage(doc, 0, { scale: 0.1, rotation: 1 });
    expect(rotated.width).toBe(84);
    const thumb = renderThumbnail(doc, 0, 100);
    expect(thumb.width).toBe(100);
    expect(deviceScale(doc.pageInfo(0), 1, 2)).toBe(2);
    expect(deviceScale({ width: 20000, height: 20000 }, 1, 2)).toBeLessThan(1);
    doc.dispose();
  });
});
