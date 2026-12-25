// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import { addDisplayedText, firstCharacterBox, sharedPicture } from './helpers/page-tools';
import { get } from '@/engine/pdfdoc/compact';
import { createGridSplit } from '@/engine/pdfdoc/page-tools-grid';
import { PdfDocument } from '@/engine/pdfium/document';
import { createBlankDocument } from '@/engine/pdfium/create';
import { getPageBoxes } from '@/engine/pdfium/pages';
import { DisplayTransform } from '@/engine/text/model/DisplayTransform';
import { createField, FIELD, readFields } from '@/engine/pdfium/forms';
import { ANNOT, createAnnotation, readAnnotations } from '@/engine/pdfium/annots';
import { renderPage } from '@/engine/pdfium/render';
import { extractPageText } from '@/engine/pdfium/text';
import { readLinks } from '@/engine/pdfium/links';
import { buildClassicPdf } from './text/pdfFixtures';

it.each([2, 4, 9] as const)(
  'PDF grid split produces 2, 4 or 9 pages per source page in displayed reading order (%i)',
  async (count) => {
    const cols = count === 2 ? 2 : Math.sqrt(count);
    const rows = count / cols;
    const source = await PdfDocument.open(
      await createBlankDocument(4, { width: 240, height: 420 }),
    );
    try {
      for (let rotation = 0; rotation < 4; rotation++) {
        const page = source.page(rotation);
        source.m.FPDFPage_SetMediaBox(page, 10, 20, 250, 440);
        source.m.FPDFPage_SetCropBox(page, 30, 40, 210, 400);
        source.m.FPDFPage_SetRotation(page, rotation);
        source.invalidatePageInfo(rotation);
        const info = source.pageInfo(rotation);
        for (let cell = 0; cell < count; cell++) {
          addDisplayedText(
            source,
            rotation,
            `Cell${cell}`,
            (((cell % cols) + 0.4) * info.width) / cols,
            info.height - ((Math.floor(cell / cols) + 0.5) * info.height) / rows,
          );
        }
      }
      const bytes = source.save();
      const output = await PdfDocument.open(await createGridSplit(bytes, count));
      try {
        expect(output.pageCount).toBe(4 * count);
        for (let index = 0; index < output.pageCount; index++) {
          const rotation = Math.floor(index / count);
          const original = source.pageInfo(rotation);
          const info = output.pageInfo(index);
          expect(info.rotation).toBe(rotation);
          expect(info.width).toBeCloseTo(original.width / cols);
          expect(info.height).toBeCloseTo(original.height / rows);
          const crop = getPageBoxes(output, index);
          expect(crop.media).toEqual(crop.crop);
          const text = firstCharacterBox(output, index, `Cell${index % count}`);
          const point = DisplayTransform.fromPage(
            output.m,
            output.page(index),
            info.width,
            info.height,
          ).apply((text.left + text.right) / 2, (text.bottom + text.top) / 2);
          expect(point.x).toBeGreaterThan(0);
          expect(point.y).toBeGreaterThan(0);
          expect(point.x).toBeLessThan(info.width);
          expect(point.y).toBeLessThan(info.height);
          expect(output.m.FPDFPage_CountObjects(output.page(index))).toBe(count);
        }
        expect(source.save()).toEqual(bytes);
      } finally {
        output.dispose();
      }
    } finally {
      source.dispose();
    }
  },
);

it('PDF grid split keeps page links: each opens the cell that shows its place', async () => {
  const page = '/Type /Page /Parent 2 0 R /MediaBox [0 0 300 500]';
  const link = (target: string) =>
    `<< /Type /Annot /Subtype /Link /Rect [10 10 50 50] /Border [0 0 0] ${target} >>`;
  const links = [
    link('/Dest [4 0 R /Fit]'),
    link('/Dest [4 0 R /XYZ null 400 null]'),
    link('/A << /S /GoTo /D [4 0 R /XYZ 200 250 0] >>'),
    link('/Dest /place'),
    link('/Dest [3 0 R /XYZ 0 100 0]'),
    link('/Dest [5 0 R /XYZ 10 400 0]'),
    link('/A << /S /URI /URI (https://example.com/) >>'),
    link('/Dest [4 0 R /FitH 100]'),
    link('/Dest [4 0 R /FitR 200 50 250 100]'),
    link('/Dest [4 0 R /FitH null]'),
  ];
  const book = buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R /Dests << /place [4 0 R /XYZ 9 9 0] >> >>' },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>' },
      { num: 3, body: `<< ${page} /Annots [${links.join(' ')}] >>` },
      { num: 4, body: `<< ${page} >>` },
      { num: 5, body: `<< ${page} /Rotate 90 >>` },
    ],
    1,
  );
  const site = 'https://example.com/';
  for (const [count, targets] of [
    [2, [2, 2, 3, 2, 0, 5, site, 2, 3, 2]],
    [4, [4, 4, 7, 6, 2, 9, site, 6, 7, 4]],
  ] as const) {
    const output = await PdfDocument.open(await createGridSplit(book, count));
    for (let cell = 0; cell < count; cell++)
      expect(readLinks(output, cell).map(({ pageIndex, uri }) => uri ?? pageIndex)).toEqual(
        targets,
      );
    output.dispose();
  }
});

it('PDF grid split maps rotated offset crop boxes without losing vector text', async () => {
  const source = await PdfDocument.open(await createBlankDocument(1, { width: 240, height: 420 }));
  const page = source.page(0);
  source.m.FPDFPage_SetMediaBox(page, 10, 20, 250, 440);
  source.m.FPDFPage_SetCropBox(page, 30, 40, 210, 400);
  source.m.FPDFPage_SetRotation(page, 1);
  source.invalidatePageInfo(0);
  createField(source, 0, {
    type: FIELD.TEXTFIELD,
    name: 'Name',
    value: 'Ada',
    rect: { left: 50, bottom: 70, right: 120, top: 100 },
  });
  const hidden = createField(source, 0, {
    type: FIELD.TEXTFIELD,
    name: 'Hidden',
    value: 'Secret',
    rect: { left: 50, bottom: 120, right: 120, top: 150 },
  });
  const widget = source.m.FPDFPage_GetAnnot(page, hidden);
  source.m.FPDFAnnot_SetFlags(widget, 2);
  source.m.FPDFPage_CloseAnnot(widget);
  createAnnotation(source, 0, {
    subtype: ANNOT.SQUARE,
    rect: { left: 50, bottom: 50, right: 100, top: 70 },
    contents: 'Retained annotation',
  });
  addDisplayedText(source, 0, 'First', 30, 100);
  try {
    const bytes = source.save();
    const output = await PdfDocument.open(await createGridSplit(bytes, 2));
    try {
      expect(getPageBoxes(output, 0).crop).toEqual({ left: 30, bottom: 40, right: 210, top: 220 });
      expect(getPageBoxes(output, 1).crop).toEqual({ left: 30, bottom: 220, right: 210, top: 400 });
      expect(readFields(output, 0)).toEqual([]);
      expect(extractPageText(output, 0)).toContain('Ada');
      expect(extractPageText(output, 0)).not.toContain('Secret');
      expect(readAnnotations(output, 0)[0]).toMatchObject({
        subtype: ANNOT.SQUARE,
        contents: 'Retained annotation',
      });
      expect(readFields(source, 0)).toHaveLength(2);
      expect(source.save()).toEqual(bytes);
    } finally {
      output.dispose();
    }
  } finally {
    source.dispose();
  }
});

it('PDF grid split keeps one copy of a picture that several pages share', async () => {
  const output = await PdfDocument.open(await createGridSplit(sharedPicture(), 4));
  const pdf = output.readForCopy();
  expect(output.pageCount).toBe(12);
  expect(pdf.numbers.filter((num) => get(pdf.object(num).value, 'ColorSpace'))).toHaveLength(1);
  output.dispose();
});

it('PDF grid split preserves selected button appearances and excludes hidden widgets', async () => {
  const source = await PdfDocument.open(await createBlankDocument(1, { width: 200, height: 200 }));
  try {
    createField(source, 0, {
      type: FIELD.CHECKBOX,
      name: 'Selected',
      value: 'Yes',
      rect: { left: 20, bottom: 130, right: 60, top: 170 },
      backgroundColor: { r: 0, g: 0, b: 255 },
    });
    for (const [offset, flags] of [1, 2, 32].entries()) {
      const index = createField(source, 0, {
        type: FIELD.TEXTFIELD,
        name: `Hidden${flags}`,
        value: `Secret${flags}`,
        rect: { left: 110, bottom: 10 + offset * 50, right: 190, top: 50 + offset * 50 },
        backgroundColor: { r: 255, g: 0, b: 0 },
      });
      const annot = source.m.FPDFPage_GetAnnot(source.page(0), index);
      source.m.FPDFAnnot_SetFlags(annot, flags);
      source.m.FPDFPage_CloseAnnot(annot);
    }
    const bytes = source.save();
    const output = await PdfDocument.open(await createGridSplit(bytes, 2));
    try {
      const bitmap = renderPage(output, 0, { scale: 1 });
      let blue = 0,
        dark = 0;
      for (let i = 0; i < bitmap.data.length; i += 4) {
        if (bitmap.data[i] === 0 && bitmap.data[i + 1] === 0 && bitmap.data[i + 2] === 255) blue++;
        if (bitmap.data[i] < 30 && bitmap.data[i + 1] < 30 && bitmap.data[i + 2] < 30) dark++;
      }
      expect(blue).toBeGreaterThan(500);
      expect(dark).toBeGreaterThan(100);
      expect(readFields(output, 0)).toEqual([]);
      expect(extractPageText(output, 1)).not.toContain('Secret');
      const hidden = renderPage(output, 1, { scale: 1 });
      expect(Array.from(hidden.data).every((value) => value === 255)).toBe(true);
      const reopened = await PdfDocument.open(bytes);
      try {
        expect(readFields(reopened, 0)).toHaveLength(4);
      } finally {
        reopened.dispose();
      }
      expect(source.save()).toEqual(bytes);
    } finally {
      output.dispose();
    }
  } finally {
    source.dispose();
  }
});
