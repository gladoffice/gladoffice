// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import { firstCharacterBox, numberedPages, sharedPicture } from './helpers/page-tools';
import { get } from '@/engine/pdfdoc/compact';
import { createNup } from '@/engine/pdfdoc/page-tools-nup';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractDocumentText, extractPageText } from '@/engine/pdfium/text';
import { createField, FIELD, readFields } from '@/engine/pdfium/forms';
import { ANNOT, createAnnotation } from '@/engine/pdfium/annots';
import { renderPage } from '@/engine/pdfium/render';

it('PDF N-up cancels between output sheets without changing the source bytes', async () => {
  const bytes = await numberedPages(8);
  const before = bytes.slice();
  const controller = new AbortController();
  const pending = createNup(
    bytes,
    { perSheet: 2, direction: 'horizontal', separator: false },
    undefined,
    controller.signal,
  );
  setTimeout(() => controller.abort(), 0);
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  expect(bytes).toEqual(before);
});

it.each(['horizontal', 'vertical'] as const)(
  'PDF N-up places 2 through 16 source pages in the selected traversal order (%s)',
  async (direction) => {
    const bytes = await numberedPages(16);
    for (let count = 2; count <= 16; count++) {
      const output = await PdfDocument.open(
        await createNup(bytes, { perSheet: count, direction, separator: false }),
      );
      try {
        expect(output.pageCount).toBe(Math.ceil(16 / count));
        const cols = count === 2 ? 2 : Math.ceil(Math.sqrt(count));
        const rows = Math.ceil(count / cols);
        const sheetW = count === 2 ? 400 : 200;
        const sheetH = count === 2 ? 200 : 400;
        expect(output.pageInfo(0)).toMatchObject({ width: sheetW, height: sheetH, rotation: 0 });
        for (let i = 0; i < 16; i++) {
          const page = Math.floor(i / count);
          const cell = i % count;
          const col = direction === 'vertical' ? Math.floor(cell / rows) : cell % cols;
          const row = direction === 'vertical' ? cell % rows : Math.floor(cell / cols);
          const box = firstCharacterBox(output, page, `P${String(i + 1).padStart(2, '0')}`);
          expect(box.left).toBeGreaterThanOrEqual((col * sheetW) / cols);
          expect(box.right).toBeLessThanOrEqual(((col + 1) * sheetW) / cols);
          expect(box.bottom).toBeGreaterThanOrEqual(sheetH - ((row + 1) * sheetH) / rows);
          expect(box.top).toBeLessThanOrEqual(sheetH - (row * sheetH) / rows);
        }
      } finally {
        output.dispose();
      }
    }
  },
);

it('PDF N-up handles blank, mixed-size and rotated pages and a partially filled last sheet', async () => {
  const bytes = await numberedPages(5, true);
  const source = await PdfDocument.open(bytes);
  const before = source.save();
  const output = await PdfDocument.open(
    await createNup(bytes, { perSheet: 2, direction: 'horizontal', separator: false }),
  );
  try {
    expect(output.pageCount).toBe(3);
    expect(output.pageInfo(0)).toMatchObject({ width: 380, height: 180 });
    expect(extractDocumentText(output).map((text) => text.match(/P\d+/g))).toEqual([
      ['P01'],
      ['P03', 'P04'],
      ['P05'],
    ]);
    expect(source.save()).toEqual(before);
    for (const [index, text] of [
      [0, 'P01'],
      [1, 'P03'],
      [1, 'P04'],
      [2, 'P05'],
    ] as const) {
      const box = firstCharacterBox(output, index, text);
      expect(box.top - box.bottom).toBeGreaterThan(0);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(380);
      expect(box.bottom).toBeGreaterThanOrEqual(0);
      expect(box.top).toBeLessThanOrEqual(180);
    }
    expect(output.m.FPDFPage_CountObjects(output.page(2))).toBe(1);
  } finally {
    source.dispose();
    output.dispose();
  }
});

it('PDF N-up keeps one copy of a picture that several pages share', async () => {
  const output = await PdfDocument.open(
    await createNup(sharedPicture(), { perSheet: 2, direction: 'horizontal', separator: false }),
  );
  const pdf = output.readForCopy();
  expect(output.pageCount).toBe(2);
  expect(pdf.numbers.filter((num) => get(pdf.object(num).value, 'ColorSpace'))).toHaveLength(1);
  const { data, width } = renderPage(output, 0, { scale: 1 });
  for (const x of [50, 150]) expect(data[(100 * width + x) * 4]).toBe('P'.charCodeAt(0));
  output.dispose();
});

it('PDF N-up preserves visible annotation and widget appearances as vector content', async () => {
  const source = await PdfDocument.open(await numberedPages(1));
  const field = createField(source, 0, {
    type: FIELD.TEXTFIELD,
    name: 'Name',
    value: 'Ada',
    rect: { left: 20, bottom: 50, right: 180, top: 100 },
    fontSize: 20,
  });
  const widget = source.m.FPDFPage_GetAnnot(source.page(0), field);
  source.m.FPDFAnnot_SetAP(widget, 0, 0);
  source.m.FPDFPage_CloseAnnot(widget);
  createAnnotation(source, 0, {
    subtype: ANNOT.SQUARE,
    rect: { left: 20, bottom: 300, right: 100, top: 340 },
    interiorColor: { r: 0, g: 0, b: 255 },
  });
  const bytes = source.save();
  const output = await PdfDocument.open(
    await createNup(bytes, { perSheet: 2, direction: 'horizontal', separator: false }),
  );
  try {
    expect(extractPageText(output, 0)).toContain('Ada');
    expect(extractPageText(output, 0)).toContain('P01');
    expect(output.m.FPDFPageObj_GetType(output.m.FPDFPage_GetObject(output.page(0), 0))).toBe(5);
    const image = renderPage(output, 0, { scale: 1 });
    let blue = 0;
    for (let i = 0; i < image.data.length; i += 4)
      if (image.data[i] === 0 && image.data[i + 1] === 0 && image.data[i + 2] === 255) blue++;
    expect(blue).toBeGreaterThan(500);
    expect(source.m.FPDFPage_GetAnnotCount(source.page(0))).toBe(2);
    expect(source.save()).toEqual(bytes);
  } finally {
    source.dispose();
    output.dispose();
  }
});

it('PDF N-up separators survive saving as document vector strokes', async () => {
  const bytes = await numberedPages(3);
  const output = await PdfDocument.open(
    await createNup(bytes, { perSheet: 4, direction: 'vertical', separator: true }),
  );
  try {
    const page = output.page(0);
    const types = Array.from({ length: output.m.FPDFPage_CountObjects(page) }, (_, i) =>
      output.m.FPDFPageObj_GetType(output.m.FPDFPage_GetObject(page, i)),
    );
    expect(types.filter((type) => type === 5)).toHaveLength(3);
    expect(types.filter((type) => type === 2)).toHaveLength(2);
    const image = renderPage(output, 0, { scale: 2 });
    const center = ((image.height / 2) * image.width + image.width / 2) * 4;
    expect(image.data[center]).toBeLessThan(220);
  } finally {
    output.dispose();
  }
});

it('PDF N-up keeps selected button appearances and excludes invisible, hidden and non-viewable widgets', async () => {
  const source = await PdfDocument.open(await numberedPages(1));
  try {
    createField(source, 0, {
      type: FIELD.CHECKBOX,
      name: 'Selected',
      value: 'Yes',
      rect: { left: 20, bottom: 250, right: 80, top: 310 },
      backgroundColor: { r: 0, g: 0, b: 255 },
    });
    for (const [offset, flags] of [1, 2, 32].entries()) {
      const index = createField(source, 0, {
        type: FIELD.TEXTFIELD,
        name: `Hidden${flags}`,
        value: `Secret${flags}`,
        rect: { left: 20, bottom: 20 + offset * 60, right: 180, top: 60 + offset * 60 },
        backgroundColor: { r: 255, g: 0, b: 0 },
      });
      const widget = source.m.FPDFPage_GetAnnot(source.page(0), index);
      source.m.FPDFAnnot_SetFlags(widget, flags);
      source.m.FPDFPage_CloseAnnot(widget);
    }
    const bytes = source.save();
    const output = await PdfDocument.open(
      await createNup(bytes, { perSheet: 2, direction: 'horizontal', separator: false }),
    );
    try {
      expect(extractPageText(output, 0)).toContain('P01');
      expect(extractPageText(output, 0)).not.toContain('Secret');
      expect(readFields(output, 0)).toEqual([]);
      const bitmap = renderPage(output, 0, { scale: 2 });
      let blue = 0;
      let red = 0;
      let darkInButton = 0;
      for (let y = 0; y < bitmap.height; y++) {
        for (let x = 0; x < bitmap.width; x++) {
          const i = (y * bitmap.width + x) * 4;
          if (bitmap.data[i] === 0 && bitmap.data[i + 1] === 0 && bitmap.data[i + 2] === 255)
            blue++;
          if (bitmap.data[i] === 255 && bitmap.data[i + 1] === 0 && bitmap.data[i + 2] === 0) red++;
          if (
            x >= 120 &&
            x < 180 &&
            y >= 90 &&
            y < 150 &&
            bitmap.data[i] < 30 &&
            bitmap.data[i + 1] < 30 &&
            bitmap.data[i + 2] < 30
          )
            darkInButton++;
        }
      }
      expect(blue).toBeGreaterThan(1000);
      expect(darkInButton).toBeGreaterThan(100);
      expect(red).toBe(0);
      expect(readFields(source, 0)).toHaveLength(4);
      expect(source.save()).toEqual(bytes);
    } finally {
      output.dispose();
    }
  } finally {
    source.dispose();
  }
});
