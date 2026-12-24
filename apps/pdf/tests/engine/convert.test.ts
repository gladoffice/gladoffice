// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import {
  documentText,
  extractImages,
  imagePlacements,
  imagesToPdf,
  jpegSize,
  pictureToImage,
  renderPages,
  renderPagesToPng,
  type PictureDecoder,
} from '@/engine/convert';
import { extractPageText, FPDF_PAGEOBJ_IMAGE } from '@/engine/pdfium/text';
import { renderPage } from '@/engine/pdfium/render';
import { makeFixture } from './helpers/fixtures';
import { buildClassicPdf, streamBody } from './text/pdfFixtures';
import { unzlibSync } from 'fflate';

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47];

/** An 8-bit RGBA PNG as the exporter writes it: every row with filter 0. */
function decodePng(png: Uint8Array): { width: number; height: number; rgba: Uint8Array } {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  expect([png[24], png[25]]).toEqual([8, 6]);
  const idat: Uint8Array[] = [];
  for (let at = 8; at < png.length;) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    if (type === 'IDAT') idat.push(png.subarray(at + 8, at + 8 + length));
    at += length + 12;
  }
  const joined = new Uint8Array(idat.reduce((n, part) => n + part.length, 0));
  idat.reduce((at, part) => (joined.set(part, at), at + part.length), 0);
  const raw = unzlibSync(joined);
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    expect(raw[y * (width * 4 + 1)]).toBe(0);
    rgba.set(raw.subarray(y * (width * 4 + 1) + 1, (y + 1) * (width * 4 + 1)), y * width * 4);
  }
  return { width, height, rgba };
}

function solidRgba(w: number, h: number, rgb: [number, number, number]): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) out.set([...rgb, 255], i * 4);
  return out;
}

function firstJpegFixture(): Uint8Array | null {
  const candidates = ['tests/fixtures/stirling/images.pdf', 'tests/fixtures/stirling/image.pdf'];
  for (const c of candidates) {
    try {
      return new Uint8Array(readFileSync(join(process.cwd(), c)));
    } catch {
      /* try next */
    }
  }
  return null;
}

describe('images → PDF', () => {
  it('makes one fitted page per image', async () => {
    const bytes = await imagesToPdf([
      { width: 200, height: 100, rgba: solidRgba(200, 100, [255, 0, 0]), dpi: 72 },
      { width: 96, height: 192, rgba: solidRgba(96, 192, [0, 0, 255]) },
    ]);
    const doc = await PdfDocument.open(bytes);
    expect(doc.pageCount).toBe(2);
    expect([Math.round(doc.pageInfo(0).width), Math.round(doc.pageInfo(0).height)]).toEqual([
      200, 100,
    ]);
    expect([Math.round(doc.pageInfo(1).width), Math.round(doc.pageInfo(1).height)]).toEqual([
      72, 144,
    ]);
    const page = doc.page(0);
    expect(doc.m.FPDFPage_CountObjects(page)).toBe(1);
    expect(doc.m.FPDFPageObj_GetType(doc.m.FPDFPage_GetObject(page, 0))).toBe(FPDF_PAGEOBJ_IMAGE);
    doc.dispose();
  });

  it('centres images on fixed page sizes', async () => {
    const bytes = await imagesToPdf(
      [{ width: 400, height: 100, rgba: solidRgba(400, 100, [0, 128, 0]) }],
      { pageSize: 'a4', margin: 36 },
    );
    const doc = await PdfDocument.open(bytes);
    // Landscape A4 for a wide image.
    expect(Math.round(doc.pageInfo(0).width)).toBe(842);
    expect(Math.round(doc.pageInfo(0).height)).toBe(595);
    doc.dispose();
  });

  it('reads JPEG dimensions', () => {
    // Minimal JPEG header: SOI, JFIF APP0 (dpi 300), SOF0 16x8.
    const jpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x01,
      0x2c, 0x01, 0x2c, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x08, 0x00, 0x10, 0x01,
      0x01, 0x11, 0x00,
    ]);
    expect(jpegSize(jpeg)).toEqual({ width: 16, height: 8, dpi: 300 });
    expect(jpegSize(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});

describe('PDF → images / text', () => {
  it('renders pages to PNG at the requested resolution', async () => {
    const doc = await PdfDocument.open(await makeFixture('two-pages'));
    const files = await renderPagesToPng(doc, [0, 1], 36, 'doc');
    expect(files.map((f) => f.name)).toEqual(['doc-1.png', 'doc-2.png']);
    for (const f of files) expect(Array.from(f.bytes.subarray(0, 4))).toEqual(PNG_SIG);
    // IHDR width of page 1 (595pt at 36 dpi ≈ 298px)
    const w = new DataView(files[0]!.bytes.buffer, files[0]!.bytes.byteOffset).getUint32(16);
    expect(w).toBe(Math.round((595 * 36) / 72));
    doc.dispose();
  });

  it('pages drawn to print or export give the thread back between pages', async () => {
    const doc = await PdfDocument.open(await makeFixture('two-pages'));
    try {
      let yields = 0;
      vi.stubGlobal('scheduler', { yield: async () => void yields++ });
      const seen: number[] = [];
      await renderPages(doc, [0, 1, 0], 36, () => {
        seen.push(yields);
      });
      expect(seen).toEqual([0, 1, 2]);
    } finally {
      vi.unstubAllGlobals();
      doc.dispose();
    }
  });

  it('PDF to images writes every page as a PNG of its own content, in page order', async () => {
    const page = (num: number, content: number) => ({
      num,
      body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 50] /Contents ${content} 0 R >>`,
    });
    const fill = (num: number, rgb: string) => ({
      num,
      body: streamBody('', `${rgb} rg 0 0 100 50 re f`),
    });
    const bytes = buildClassicPdf(
      [
        { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
        { num: 2, body: '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>' },
        page(3, 6),
        page(4, 7),
        page(5, 8),
        fill(6, '1 0 0'),
        fill(7, '0 1 0'),
        fill(8, '0 0 1'),
      ],
      1,
    );
    const doc = await PdfDocument.open(bytes);
    try {
      const centre = (png: Uint8Array) => {
        const { width, height, rgba } = decodePng(png);
        const i = ((height >> 1) * width + (width >> 1)) * 4;
        return [...rgba.subarray(i, i + 4)];
      };
      const all = await renderPagesToPng(doc, [0, 1, 2], 72, 'doc');
      expect(all.map((f) => f.name)).toEqual(['doc-1.png', 'doc-2.png', 'doc-3.png']);
      expect(all.map((f) => centre(f.bytes))).toEqual([
        [255, 0, 0, 255],
        [0, 255, 0, 255],
        [0, 0, 255, 255],
      ]);
      expect(
        all.map((f) => decodePng(f.bytes)).map(({ width, height }) => [width, height]),
      ).toEqual([
        [100, 50],
        [100, 50],
        [100, 50],
      ]);
      const some = await renderPagesToPng(doc, [2, 0], 72, 'doc');
      expect(some.map((f) => [f.name, centre(f.bytes)])).toEqual([
        ['doc-3.png', [0, 0, 255, 255]],
        ['doc-1.png', [255, 0, 0, 255]],
      ]);
    } finally {
      doc.dispose();
    }
  });

  it('exports text with a form feed between pages', async () => {
    const doc = await PdfDocument.open(await makeFixture('text'));
    const text = documentText(doc);
    expect(text).toContain(extractPageText(doc, 0).trim());
    const two = await PdfDocument.open(await makeFixture('two-pages'));
    expect(documentText(two).split('\f')).toHaveLength(2);
    two.dispose();
    doc.dispose();
  });
});

describe('extract images', () => {
  it('extracts a bitmap image as PNG and passes JPEGs through', async () => {
    const bytes = await imagesToPdf([
      { width: 30, height: 20, rgba: solidRgba(30, 20, [10, 20, 30]) },
    ]);
    const doc = await PdfDocument.open(bytes);
    const images = await extractImages(doc);
    expect(images).toHaveLength(1);
    expect(images[0]).toMatchObject({
      pageIndex: 0,
      kind: 'png',
      width: 30,
      height: 20,
      name: 'page1-image1.png',
    });
    expect(Array.from(images[0]!.bytes.subarray(0, 4))).toEqual(PNG_SIG);
    doc.dispose();

    const jpegDoc = firstJpegFixture();
    if (jpegDoc) {
      const d2 = await PdfDocument.open(jpegDoc);
      const found = await extractImages(d2);
      expect(found.length).toBeGreaterThan(0);
      for (const img of found) {
        if (img.kind === 'jpeg') expect(Array.from(img.bytes.subarray(0, 2))).toEqual([0xff, 0xd8]);
      }
      d2.dispose();
    }
  });

  // an 80 x 80 red JPEG
  const RED_JPEG = Uint8Array.from(
    atob(
      '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCABQAFADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDLoooriPpgooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigD/9k=',
    ),
    (c) => c.charCodeAt(0),
  );

  async function mixedDoc() {
    // page 1: a tiny icon; pages 2 and 3: the same picture; page 4: a JPEG
    const bytes = await imagesToPdf([
      { width: 20, height: 20, rgba: solidRgba(20, 20, [0, 0, 0]) },
      { width: 100, height: 70, rgba: solidRgba(100, 70, [0, 128, 0]) },
      { width: 100, height: 70, rgba: solidRgba(100, 70, [0, 128, 0]) },
      { width: 80, height: 80, jpeg: RED_JPEG },
    ]);
    return PdfDocument.open(bytes);
  }

  it('PDF extract images skips tiny images, keeps one of identical images and converts to PNG', async () => {
    const doc = await mixedDoc();
    const all = await extractImages(doc);
    expect(all.map((i) => [i.pageIndex, i.kind])).toEqual([
      [0, 'png'],
      [1, 'png'],
      [2, 'png'],
      [3, 'jpeg'],
    ]);
    const filtered = await extractImages(doc, undefined, undefined, {
      skipSmall: true,
      dedupe: true,
    });
    expect(filtered.map((i) => [i.pageIndex, i.kind])).toEqual([
      [1, 'png'],
      [3, 'jpeg'],
    ]);
    const png = await extractImages(doc, [3], undefined, { format: 'png' });
    expect(png).toHaveLength(1);
    expect(png[0]).toMatchObject({ kind: 'png', name: 'page4-image1.png', width: 80, height: 80 });
    expect(Array.from(png[0]!.bytes.subarray(0, 4))).toEqual(PNG_SIG);
    doc.dispose();
  });

  it('PDF extract images reads only the chosen pages and objects', async () => {
    const doc = await mixedDoc();
    const pages = await extractImages(doc, [1, 3]);
    expect(pages.map((i) => i.pageIndex)).toEqual([1, 3]);
    const [placement] = imagePlacements(doc, 2);
    expect(placement!.bounds.right - placement!.bounds.left).toBeCloseTo(75, 0);
    expect(placement!.bounds.top - placement!.bounds.bottom).toBeCloseTo(52.5, 0);
    const one = await extractImages(doc, [2], undefined, { objects: [placement!.objectIndex] });
    expect(one.map((i) => i.name)).toEqual(['page3-image1.png']);
    expect(
      await extractImages(doc, [2], undefined, { objects: [placement!.objectIndex + 1] }),
    ).toEqual([]);
    doc.dispose();
  });
});

describe('pictures the browser cannot draw (docs/spec/conversions.md, 8. PDF)', () => {
  const browser = async (file: { name: string }) => {
    throw new Error(`the browser path got ${file.name}`);
  };

  it('AVIF, TIFF, HEIC and PSD pictures are decoded before they become PDF pages', async () => {
    const seen: string[] = [];
    const decoder: PictureDecoder = async (blob) => {
      seen.push(blob.type);
      return { width: 40, height: 20, data: new Uint8ClampedArray(solidRgba(40, 20, [9, 9, 9])) };
    };
    const load = vi.fn(async () => decoder);
    const names = ['a.avif', 'b.tiff', 'c.TIF', 'd.heic', 'e.heif', 'f.psd'];
    const images = [];
    for (const name of names)
      images.push(await pictureToImage({ name, bytes: new Uint8Array([1, 2, 3]) }, browser, load));
    expect(seen).toEqual([
      'image/avif',
      'image/tiff',
      'image/tiff',
      'image/heic',
      'image/heif',
      'image/vnd.adobe.photoshop',
    ]);
    expect(images.map((i) => [i.name, i.width, i.height])).toEqual(
      names.map((name) => [name, 40, 20]),
    );
    const doc = await PdfDocument.open(await imagesToPdf(images, { pageSize: 'fit' }));
    expect(doc.pageCount).toBe(6);
    expect(doc.m.FPDFPage_CountObjects(doc.page(5))).toBe(1);
    doc.dispose();
  });

  it("a picture's page keeps no colour under fully transparent pixels", async () => {
    // a cut-out PSD: a red pixel, then a pixel whose colour is hidden under alpha 0
    const data = new Uint8ClampedArray([255, 0, 0, 255, 10, 200, 30, 0]);
    const decoder: PictureDecoder = async () => ({ width: 2, height: 1, data });
    const image = await pictureToImage(
      { name: 'cut.psd', bytes: new Uint8Array([1]) },
      browser,
      async () => decoder,
    );
    expect(Array.from(image.rgba!)).toEqual([255, 0, 0, 255, 0, 0, 0, 0]);
    const plain = await pictureToImage(
      { name: 'cut.png', bytes: new Uint8Array([1]) },
      async (file) => ({ name: file.name, width: 2, height: 1, rgba: new Uint8Array(data) }),
      async () => decoder,
    );
    expect(Array.from(plain.rgba!)).toEqual([255, 0, 0, 255, 0, 0, 0, 0]);
  });

  it('the picture decoder loads only for those formats', async () => {
    const load = vi.fn(async (): Promise<PictureDecoder> => {
      throw new Error('not for these');
    });
    const plain = vi.fn(async (file: { name: string }) => ({
      name: file.name,
      width: 1,
      height: 1,
    }));
    for (const name of ['a.png', 'b.jpg', 'c.jpeg', 'd.gif', 'e.bmp', 'f.webp'])
      await pictureToImage({ name, bytes: new Uint8Array([1]) }, plain, load);
    expect(plain).toHaveBeenCalledTimes(6);
    expect(load).not.toHaveBeenCalled();
  });
});

describe('JPEG orientation (docs/spec/conversions.md, 8. PDF)', () => {
  /** 32 × 16 baseline JPEG, 4:4:4, quadrants red | lime over blue | white */
  const QUADRANTS = Uint8Array.from(
    atob(
      '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAIBAQEBAQIBAQECAgICAgQDAgICAgUEBAMEBgUGBgYFBgYGBwkIBgcJBwYGCAsICQoKCgoKBggLDAsKDAkKCgr/2wBDAQICAgICAgUDAwUKBwYHCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgr/wAARCAAQACADAREAAhEBAxEB/8QAFwABAQEBAAAAAAAAAAAAAAAAAAkICv/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAYAQEAAwEAAAAAAAAAAAAAAAAACAkKB//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AMXopr/AFKEW2FcBBttMWsAO4hQG6oA//9k=',
    ),
    (c) => c.charCodeAt(0),
  );

  /** the JPEG with an APP1 EXIF segment after its APP0, holding only IFD0 tag 0x0112 */
  function withOrientation(orientation: number, bigEndian: boolean): Uint8Array {
    const tiff = new DataView(new ArrayBuffer(26));
    const le = !bigEndian;
    tiff.setUint16(0, bigEndian ? 0x4d4d : 0x4949);
    tiff.setUint16(2, 42, le);
    tiff.setUint32(4, 8, le); // IFD0 offset
    tiff.setUint16(8, 1, le); // one entry
    tiff.setUint16(10, 0x0112, le);
    tiff.setUint16(12, 3, le); // SHORT
    tiff.setUint32(14, 1, le);
    tiff.setUint16(18, orientation, le);
    tiff.setUint32(22, 0, le); // no next IFD
    const body = [...new TextEncoder().encode('Exif'), 0, 0, ...new Uint8Array(tiff.buffer)];
    const app1 = [0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body];
    const app0End = 4 + ((QUADRANTS[4]! << 8) | QUADRANTS[5]!);
    return new Uint8Array([
      ...QUADRANTS.subarray(0, app0End),
      ...app1,
      ...QUADRANTS.subarray(app0End),
    ]);
  }

  type Colour = 'red' | 'lime' | 'blue' | 'white';
  const colourAt = (
    bmp: { width: number; data: Uint8Array | Uint8ClampedArray },
    x: number,
    y: number,
  ): Colour => {
    const i = (Math.round(y) * bmp.width + Math.round(x)) * 4;
    const [r, g, b] = [bmp.data[i]! > 128, bmp.data[i + 1]! > 128, bmp.data[i + 2]! > 128];
    if (r && g && b) return 'white';
    return r ? 'red' : g ? 'lime' : 'blue';
  };

  // the corners as the picture is seen (top-left, top-right, bottom-left, bottom-right),
  // by the EXIF definition of each value
  const SEEN: Record<number, Colour[]> = {
    1: ['red', 'lime', 'blue', 'white'],
    2: ['lime', 'red', 'white', 'blue'], // mirrored left to right
    3: ['white', 'blue', 'lime', 'red'], // turned 180°
    4: ['blue', 'white', 'red', 'lime'], // mirrored top to bottom
    5: ['red', 'blue', 'lime', 'white'], // transposed
    6: ['blue', 'red', 'white', 'lime'], // turned 90° clockwise
    7: ['white', 'lime', 'blue', 'red'], // transversed
    8: ['lime', 'white', 'red', 'blue'], // turned 90° anticlockwise
  };

  it("a JPEG's EXIF orientation is applied when it becomes a PDF page", async () => {
    for (const bigEndian of [false, true])
      for (let orientation = 1; orientation <= 8; orientation++) {
        const jpeg = withOrientation(orientation, bigEndian);
        const turned = orientation >= 5;
        // the browser reports the picture as seen; the JPEG goes in as it is
        const [width, height] = turned ? [16, 32] : [32, 16];
        const bytes = await imagesToPdf([{ width, height, jpeg }], { pageSize: 'fit' });
        const doc = await PdfDocument.open(bytes);
        const label = `orientation ${orientation}, ${bigEndian ? 'MM' : 'II'}`;
        const info = doc.pageInfo(0);
        // 96 dpi without a density: 32 px are 24 pt
        expect([Math.round(info.width), Math.round(info.height)], label).toEqual(
          turned ? [12, 24] : [24, 12],
        );
        const bmp = renderPage(doc, 0, { scale: 4 });
        const [w, h] = [bmp.width, bmp.height];
        const corners = [
          colourAt(bmp, w / 4, h / 4),
          colourAt(bmp, (3 * w) / 4, h / 4),
          colourAt(bmp, w / 4, (3 * h) / 4),
          colourAt(bmp, (3 * w) / 4, (3 * h) / 4),
        ];
        expect(corners, label).toEqual(SEEN[orientation]);
        // embedded as it is, not re-encoded
        const [embedded] = await extractImages(doc);
        expect(embedded!.kind, label).toBe('jpeg');
        expect(embedded!.bytes.length, label).toBe(jpeg.length);
        doc.dispose();
      }
  });

  it("a photo's camera data stays out of the PDF, its orientation does not", async () => {
    const photo = withOrientation(6, true);
    const note = new TextEncoder().encode('CAMERA-DATA');
    const jpeg = new Uint8Array([
      ...photo.subarray(0, 2),
      ...[0xff, 0xfe, 0, note.length + 2, ...note],
      ...photo.subarray(2),
    ]);
    const bytes = await imagesToPdf([{ width: 16, height: 32, jpeg }]);
    expect(Buffer.from(bytes).includes('CAMERA-DATA')).toBe(false);
    const doc = await PdfDocument.open(bytes);
    const bmp = renderPage(doc, 0, { scale: 4 });
    expect(colourAt(bmp, bmp.width / 4, bmp.height / 4)).toBe(SEEN[6]![0]);
    doc.dispose();
  });
});
