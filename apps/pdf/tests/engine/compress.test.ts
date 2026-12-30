// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import { compressDocument, type JpegEncoder } from '@/engine/pdfium/compress';
import { downscaleRgba } from '@/engine/pdfium/downscale';
import { readPageImages } from '@/engine/pdfium/page-images';
import { get } from '@/engine/pdfdoc/compact';
import { createImageObject, generateContent, insertObject } from '@/engine/pdfium/objects';
import { renderPage } from '@/engine/pdfium/render';
import { makeFixture } from './helpers/fixtures';
import { buildClassicPdf, streamBody } from './text/pdfFixtures';

async function withBigImage(): Promise<Uint8Array> {
  const doc = await PdfDocument.open(await makeFixture('blank'));
  const size = 1200;
  const rgba = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    rgba[i * 4] = 200;
    rgba[i * 4 + 1] = (i % size) & 255;
    rgba[i * 4 + 2] = 50;
    rgba[i * 4 + 3] = 255;
  }
  // Drawn at 144 pt: 1200 px / 2 in = 600 dpi.
  const obj = createImageObject(doc, 0, { rgba, width: size, height: size }, 100, 300, 144, 144);
  insertObject(doc, 0, obj);
  generateContent(doc, 0);
  const bytes = doc.save();
  doc.dispose();
  return bytes;
}

describe('compress', () => {
  it('box-filters pixels', () => {
    const src = new Uint8Array([
      0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 255, 255, 255, 255, 255,
    ]);
    const out = downscaleRgba(src, 2, 2, 1, 1);
    expect(Array.from(out)).toEqual([127, 127, 127, 255]);
  });

  it('resamples oversized images and shrinks the file', async () => {
    const original = await withBigImage();
    const doc = await PdfDocument.open(original);
    const report = await compressDocument(doc, { maxDpi: 150, removeMetadata: true });
    expect(report).toEqual({ imagesSeen: 1, imagesResampled: 1 });
    const saved = doc.save();
    doc.dispose();
    expect(saved.length).toBeLessThan(original.length / 4);
    const re = await PdfDocument.open(saved);
    const bmp = renderPage(re, 0, { scale: 1 });
    const i = ((842 - 372) * bmp.width + 172) * 4; // inside the image
    expect(bmp.data[i]).toBeGreaterThan(150);
    expect(bmp.data[i + 2]).toBeLessThan(100);
    re.dispose();
  });

  const PHOTO = '/Width 600 /Height 400 /ColorSpace /DeviceRGB /BitsPerComponent 8';
  const pixels = (length: number) => 'P'.repeat(length);
  const HALF = '\0'.repeat(600 * 200) + '\xff'.repeat(600 * 200);
  const GRAY = '/ColorSpace /DeviceGray /BitsPerComponent 8';
  /** A page for each content, with the picture /I to draw; `mask` is the mask it may name. */
  const pictures = (
    contents: string[],
    picture: string,
    bytes: string,
    [mask, alpha] = [GRAY, HALF],
  ) =>
    buildClassicPdf(
      [
        { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
        {
          num: 2,
          body: `<< /Type /Pages /Count ${contents.length} /MediaBox [0 0 400 400] /Resources << /XObject << /I 3 0 R >> >> /Kids [${contents.map((_, i) => `${5 + 2 * i} 0 R`).join(' ')}] >>`,
        },
        { num: 3, body: streamBody(`/Type /XObject /Subtype /Image ${picture}`, bytes) },
        {
          num: 4,
          body: streamBody(`/Type /XObject /Subtype /Image /Width 600 /Height 400 ${mask}`, alpha),
        },
        ...contents.flatMap((content, i) => [
          { num: 5 + 2 * i, body: `<< /Type /Page /Parent 2 0 R /Contents ${6 + 2 * i} 0 R >>` },
          { num: 6 + 2 * i, body: streamBody('', content) },
        ]),
      ],
      1,
    );
  const compressed = async (bytes: Uint8Array, encode?: JpegEncoder) => {
    const doc = await PdfDocument.open(bytes);
    await compressDocument(doc, { maxDpi: 150, jpegQuality: 75 }, encode);
    const saved = await PdfDocument.open(doc.save());
    doc.dispose();
    const sizes = Array.from({ length: saved.pageCount }, (_, i) =>
      readPageImages(saved, i).map((image) => image.pixels),
    );
    return { saved, sizes };
  };

  it.each([
    ['transparency', `${PHOTO} /SMask 4 0 R`, pixels(720000)],
    ['colours that are not drawn', `${PHOTO} /Mask [80 80 80 80 80 80]`, pixels(720000)],
    ['one colour through a stencil', '/Width 1600 /Height 800 /ImageMask true', pixels(160000)],
    [
      'a mask read the other way round that hides all of it',
      `${PHOTO} /SMask 4 0 R`,
      pixels(720000),
      [`${GRAY} /Decode [1 0]`, '\xff'.repeat(240000)],
    ],
    [
      'a stencil that hides all of it',
      `${PHOTO} /Mask 4 0 R`,
      pixels(720000),
      ['/ImageMask true /BitsPerComponent 1', '\xff'.repeat(30000)],
    ],
  ])('keeps a picture with %s as it looks', async (_, picture, bytes, mask?: string[]) => {
    const file = pictures(
      ['0 1 0 rg 0 0 400 400 re f 1 0 0 rg q 150 0 0 100 50 50 cm /I Do Q'],
      picture,
      bytes,
      mask as [string, string] | undefined,
    );
    const before = await PdfDocument.open(file);
    const { saved } = await compressed(file);
    expect(renderPage(saved, 0, { scale: 1 }).data).toEqual(
      renderPage(before, 0, { scale: 1 }).data,
    );
    before.dispose();
    saved.dispose();
  });

  it('measures a turned picture along its own sides', async () => {
    const file = pictures(['0 150 -100 0 200 50 cm /I Do'], PHOTO, pixels(720000));
    const { saved, sizes } = await compressed(file);
    expect(sizes).toEqual([[{ width: 313, height: 208 }]]);
    saved.dispose();
  });

  it('shrinks a picture on several pages once, for the largest place it is drawn', async () => {
    const small = '75 0 0 50 0 0 cm /I Do';
    const large = '150 0 0 100 0 0 cm /I Do';
    const { saved, sizes } = await compressed(
      pictures([small, large, small], PHOTO, pixels(720000)),
    );
    expect(sizes).toEqual(Array(3).fill([{ width: 313, height: 208 }]));
    const pdf = saved.readForCopy();
    // the picture, made without a JPEG encoder, has a mask of its own
    expect(pdf.numbers.filter((num) => get(pdf.object(num).value, 'SMask'))).toHaveLength(1);
    saved.dispose();
  });

  it('keeps a picture whose JPEG would be larger', async () => {
    const file = pictures(['150 0 0 100 0 0 cm /I Do'], PHOTO, pixels(720000));
    const { saved, sizes } = await compressed(file, async () => new Uint8Array(720001));
    expect(sizes).toEqual([[{ width: 600, height: 400 }]]);
    saved.dispose();
  });

  it('leaves low-resolution images alone', async () => {
    const original = await withBigImage();
    const doc = await PdfDocument.open(original);
    const report = await compressDocument(doc, { maxDpi: 1200 });
    expect(report.imagesResampled).toBe(0);
    doc.dispose();
  });
});
