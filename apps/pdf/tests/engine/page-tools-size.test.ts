// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import './helpers/pdfium';
import { PdfDocument } from '@/engine/pdfium/document';
import { createBlankDocument } from '@/engine/pdfium/create';
import { getPageBoxes, insertBlankPage } from '@/engine/pdfium/pages';
import { scalePagesToPaper } from '@/engine/pdfdoc/page-tools-size';
import { withUtf16 } from '@/engine/pdfium/memory';
import { createField, FIELD, readFields } from '@/engine/pdfium/forms';
import { ANNOT, createAnnotation, readAnnotation } from '@/engine/pdfium/annots';
import { addLink, readLinks } from '@/engine/pdfium/links';
import { extractPageText } from '@/engine/pdfium/text';
import { renderPage } from '@/engine/pdfium/render';

async function source(rotation = 0): Promise<PdfDocument> {
  const doc = await PdfDocument.open(await createBlankDocument(1, { width: 200, height: 100 }));
  const { m } = doc;
  const page = doc.page(0);
  m.FPDFPage_SetMediaBox(page, 20, 30, 220, 130);
  m.FPDFPage_SetCropBox(page, 20, 30, 220, 130);
  m.FPDFPage_SetRotation(page, rotation);
  const rect = m.FPDFPageObj_CreateNewRect(40, 50, 40, 20);
  m.FPDFPageObj_SetFillColor(rect, 255, 0, 0, 255);
  m.FPDFPath_SetDrawMode(rect, 1, false);
  m.FPDFPage_InsertObject(page, rect);
  const font = m.FPDFText_LoadStandardFont(doc.handle, 'Helvetica');
  const text = m.FPDFPageObj_CreateTextObj(doc.handle, font, 10);
  withUtf16(m, 'Vector text', (ptr) => m.FPDFText_SetText(text, ptr));
  m.FPDFPageObj_Transform(text, 1, 0, 0, 1, 100, 100);
  m.FPDFPage_InsertObject(page, text);
  m.FPDFPage_GenerateContent(page);
  doc.invalidatePageInfo();
  return doc;
}

describe('PDF paper size', () => {
  it.each([0, 1, 2, 3])(
    'PDF paper size scales and centers mixed rotated pages including nonzero box origins (%i)',
    async (rotation) => {
      const doc = await source(rotation);
      insertBlankPage(doc, 1, { width: 50, height: 100 });
      try {
        scalePagesToPaper(doc, { width: 400, height: 600 });
        const reopened = await PdfDocument.open(doc.save());
        try {
          expect(reopened.allPageInfos()).toEqual([
            { index: 0, width: 400, height: 600, rotation },
            { index: 1, width: 400, height: 600, rotation: 0 },
          ]);
          const k = rotation % 2 ? 3 : 2;
          const w = rotation % 2 ? 600 : 400;
          const h = rotation % 2 ? 400 : 600;
          const expected = { left: 20 * k - (w - 200 * k) / 2, bottom: 30 * k - (h - 100 * k) / 2 };
          const box = getPageBoxes(reopened, 0);
          expect(box.media).toEqual({
            ...expected,
            right: expected.left + w,
            top: expected.bottom + h,
          });
          expect(box.crop).toEqual(box.media);
          expect(extractPageText(reopened, 0)).toBe('Vector text');
          expect(reopened.m.FPDFPage_CountObjects(reopened.page(0))).toBe(2);
          const image = renderPage(reopened, 0, { scale: 1 });
          let red = 0;
          for (let i = 0; i < image.data.length; i += 4)
            if (image.data[i] === 255 && image.data[i + 1] === 0 && image.data[i + 2] === 0) red++;
          expect(red).toBeGreaterThan(40 * 20 * k * k - 200);
        } finally {
          reopened.dispose();
        }
      } finally {
        doc.dispose();
      }
    },
  );

  it('PDF paper size transforms widget and annotation geometry with the page content', async () => {
    const doc = await source();
    const rect = { left: 100, bottom: 40, right: 200, top: 60 };
    const field = createField(doc, 0, {
      type: FIELD.TEXTFIELD,
      rect,
      name: 'Name',
      value: 'Ada',
      fontSize: 10,
    });
    const highlight = createAnnotation(doc, 0, { subtype: ANNOT.HIGHLIGHT, quads: [rect] });
    const ink = createAnnotation(doc, 0, {
      subtype: ANNOT.INK,
      paths: [
        [
          { x: 30, y: 40 },
          { x: 60, y: 70 },
        ],
      ],
    });
    const line = createAnnotation(doc, 0, {
      subtype: ANNOT.LINE,
      start: { x: 80, y: 40 },
      end: { x: 90, y: 60 },
      strokeWidth: 3,
    });
    const polygon = createAnnotation(doc, 0, {
      subtype: ANNOT.POLYGON,
      vertices: [
        { x: 30, y: 40 },
        { x: 50, y: 40 },
        { x: 40, y: 60 },
      ],
    });
    const freeText = createAnnotation(doc, 0, {
      subtype: ANNOT.FREETEXT,
      rect,
      contents: 'Comment',
      fontSize: 12,
    });
    addLink(doc, 0, rect, { pageIndex: 0 });
    try {
      scalePagesToPaper(doc, { width: 400, height: 200 });
      const reopened = await PdfDocument.open(doc.save());
      try {
        expect(readFields(reopened, 0).find((f) => f.index === field)).toMatchObject({
          name: 'Name',
          value: 'Ada',
          fontSize: 20,
          rect: { left: 200, bottom: 80, right: 400, top: 120 },
        });
        expect(readAnnotation(reopened, 0, highlight).quads).toEqual([
          { left: 200, bottom: 80, right: 400, top: 120 },
        ]);
        expect(readAnnotation(reopened, 0, ink).ink).toEqual([
          [
            { x: 60, y: 80 },
            { x: 120, y: 140 },
          ],
        ]);
        expect(readAnnotation(reopened, 0, line).line).toEqual([
          { x: 160, y: 80 },
          { x: 180, y: 120 },
        ]);
        expect(readAnnotation(reopened, 0, line).strokeWidth).toBe(6);
        expect(readAnnotation(reopened, 0, polygon).vertices).toEqual([
          { x: 60, y: 80 },
          { x: 100, y: 80 },
          { x: 80, y: 120 },
        ]);
        expect(readAnnotation(reopened, 0, freeText).fontSize).toBe(24);
        expect(readLinks(reopened, 0)[0]).toMatchObject({
          pageIndex: 0,
          rect: { left: 200, bottom: 80, right: 400, top: 120 },
        });
        expect(readAnnotation(reopened, 0, highlight).hasAppearance).toBe(true);
      } finally {
        reopened.dispose();
      }
    } finally {
      doc.dispose();
    }
  });

  it.each([0, -1, NaN, Infinity])(
    'PDF paper size rejects invalid dimensions before changing any page (%s)',
    async (width) => {
      const doc = await source();
      try {
        const before = doc.save();
        expect(() => scalePagesToPaper(doc, { width, height: 600 })).toThrow();
        expect(doc.save()).toEqual(before);
      } finally {
        doc.dispose();
      }
    },
  );
});
