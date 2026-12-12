// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import { ANNOT, createAnnotation } from '@/engine/pdfium/annots';
import { renderPage } from '@/engine/pdfium/render';
import { makeFixture } from './helpers/fixtures';

// docs/spec/pdf-agent.md: the Callout tool writes the picked fill as /C
it("a FreeText callout's /C fills its box and its border and line take the text colour", async () => {
  const doc = await PdfDocument.open(await makeFixture('blank'));
  try {
    createAnnotation(doc, 0, {
      subtype: ANNOT.FREETEXT,
      rect: { left: 200, bottom: 600, right: 380, top: 660 },
      fontSize: 12,
      textColor: { r: 0, g: 0, b: 128 },
      color: { r: 255, g: 243, b: 196 },
      interiorColor: { r: 0, g: 136, b: 0 },
      strokeWidth: 2,
      contents: '',
      callout: [
        { x: 140, y: 560 },
        { x: 180, y: 630 },
        { x: 200, y: 630 },
      ],
    });
    const saved = await PdfDocument.open(doc.save());
    try {
      const bitmap = renderPage(saved, 0, { scale: 1 });
      const pixel = (x: number, y: number) => {
        const at = ((842 - y) * bitmap.width + x) * 4;
        return Array.from(bitmap.data.slice(at, at + 3));
      };
      // the interior colour is not drawn: the box is the /C colour
      expect(pixel(290, 630)).toEqual([255, 243, 196]);
      expect(pixel(290, 660)).toEqual([0, 0, 128]);
      expect(pixel(190, 630)).toEqual([0, 0, 128]);
    } finally {
      saved.dispose();
    }
  } finally {
    doc.dispose();
  }
});
