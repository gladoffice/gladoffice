// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import {
  ANNOT,
  createAnnotation,
  readAnnotations,
  updateAnnotation,
  withAnnot,
} from '@/engine/pdfium/annots';
import { renderPage } from '@/engine/pdfium/render';
import { makeFixture } from './helpers/fixtures';

// docs/spec/pdf-agent.md, markup: the Callout tool's line has an elbow 20 pt left of the box
it("a callout whose box grows over its line's elbow drops the elbow", async () => {
  const doc = await PdfDocument.open(await makeFixture('blank'));
  try {
    const rect = { left: 200, bottom: 500, right: 400, top: 560 };
    const index = createAnnotation(doc, 0, {
      subtype: ANNOT.FREETEXT,
      rect,
      fontSize: 12,
      contents: 'Note',
      strokeWidth: 1,
      callout: [
        { x: 140, y: 460 },
        { x: 180, y: 530 },
        { x: 200, y: 530 },
      ],
    });
    const count = () => withAnnot(doc, 0, index, (a) => doc.m.EPDFAnnot_GetCalloutLineCount(a));
    expect(count()).toBe(3);
    // the left edge moves 30 pt left, past the elbow
    updateAnnotation(doc, 0, index, { rect: { ...rect, left: 170 } });
    expect(count()).toBe(2);
    expect(readAnnotations(doc, 0)[0].rect.left).toBeCloseTo(170, 1);
  } finally {
    doc.dispose();
  }
});

it('moving and resizing an image stamp keeps its upright appearance', async () => {
  const doc = await PdfDocument.open(await makeFixture('blank'));
  try {
    // Two rows: red above blue. An inverted rectangle would flip these colors.
    const image = { width: 1, height: 2, rgba: new Uint8Array([255, 0, 0, 255, 0, 0, 255, 255]) };
    const index = createAnnotation(doc, 0, {
      subtype: ANNOT.STAMP,
      image,
      rect: { left: 100, bottom: 100, right: 200, top: 200 },
    });
    updateAnnotation(doc, 0, index, { translate: { dx: 100, dy: 200 } });
    updateAnnotation(doc, 0, index, { rect: { left: 200, bottom: 300, right: 400, top: 500 } });
    const saved = await PdfDocument.open(doc.save());
    try {
      expect(readAnnotations(saved, 0)[0].rect).toEqual({
        left: 200,
        bottom: 300,
        right: 400,
        top: 500,
      });
      const bitmap = renderPage(saved, 0, { scale: 1 });
      const pixel = (x: number, y: number) =>
        Array.from(
          bitmap.data.slice(
            ((842 - y) * bitmap.width + x) * 4,
            ((842 - y) * bitmap.width + x) * 4 + 3,
          ),
        );
      expect(pixel(300, 450)).toEqual([255, 0, 0]);
      expect(pixel(300, 350)).toEqual([0, 0, 255]);
      expect(pixel(150, 150)).toEqual([255, 255, 255]);
    } finally {
      saved.dispose();
    }
  } finally {
    doc.dispose();
  }
});
