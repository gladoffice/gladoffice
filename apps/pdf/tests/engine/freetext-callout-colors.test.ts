// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import {
  ANNOT,
  createAnnotation,
  readAnnotation,
  updateAnnotation,
  type AnnotationSpec,
} from '@/engine/pdfium/annots';
import { renderPage } from '@/engine/pdfium/render';
import { makeFixture } from './helpers/fixtures';

const FILL = { r: 255, g: 243, b: 196 };
const STROKE = { r: 200, g: 0, b: 0 };
const NAVY = { r: 0, g: 0, b: 128 };
const BOX = { left: 200, bottom: 600, right: 380, top: 660 };
const CALLOUT = [
  { x: 140, y: 560 },
  { x: 180, y: 630 },
  { x: 200, y: 630 },
];
const textBox = (extra: Partial<AnnotationSpec>) =>
  ({
    subtype: ANNOT.FREETEXT,
    rect: BOX,
    fontSize: 24,
    textColor: NAVY,
    strokeWidth: 2,
    contents: 'MMMMMM',
    ...extra,
  }) as AnnotationSpec;

function pixels(doc: PdfDocument) {
  const bitmap = renderPage(doc, 0, { scale: 1 });
  return (x: number, y: number) => {
    const at = ((842 - y) * bitmap.width + x) * 4;
    return Array.from(bitmap.data.slice(at, at + 3));
  };
}

/** Whether some pixel inside the box is drawn in the text colour. */
function hasNavyText(pixel: (x: number, y: number) => number[]): boolean {
  for (let y = BOX.bottom + 4; y < BOX.top - 4; y++)
    for (let x = BOX.left + 4; x < BOX.right - 4; x++) {
      const [r, g, b] = pixel(x, y);
      if (r! < 60 && g! < 60 && b! > 90) return true;
    }
  return false;
}

async function reopened(doc: PdfDocument, check: (saved: PdfDocument, text: string) => void) {
  const bytes = doc.save();
  const saved = await PdfDocument.open(bytes);
  try {
    check(saved, new TextDecoder('latin1').decode(bytes));
  } finally {
    saved.dispose();
  }
}

// docs/spec/pdf-agent.md: a FreeText's fill is /C and /IC, a callout's stroke /DA's RG
it('a FreeText callout draws its fill, its stroke on the border and line, and its text colour', async () => {
  const doc = await PdfDocument.open(await makeFixture('blank'));
  try {
    createAnnotation(doc, 0, textBox({ color: STROKE, interiorColor: FILL, callout: CALLOUT }));
    await reopened(doc, (saved, text) => {
      const pixel = pixels(saved);
      expect(pixel(370, 610)).toEqual([255, 243, 196]);
      expect(pixel(290, 660)).toEqual([200, 0, 0]);
      expect(pixel(190, 630)).toEqual([200, 0, 0]);
      expect(hasNavyText(pixel)).toBe(true);
      // other viewers laying the text out again read its colour from /DA's rg
      expect(text).toMatch(/\/DA ?\(0\.7843 0 0 RG 0 0 \.50196081 rg \/Helv 24 Tf\)/);
      expect(text).toMatch(/\/C ?\[ ?1 \.95294118 \.76862746\]/);
      expect(text).toMatch(/\/IC ?\[ ?1 \.95294118 \.76862746\]/);
      expect(readAnnotation(saved, 0, 0)).toMatchObject({
        color: STROKE,
        interiorColor: FILL,
        callout: true,
      });
    });
  } finally {
    doc.dispose();
  }
});

it("editing a FreeText callout's fill and stroke redraws them and keeps the text colour in /DA", async () => {
  const doc = await PdfDocument.open(await makeFixture('blank'));
  try {
    createAnnotation(doc, 0, textBox({ interiorColor: null, callout: CALLOUT }));
    // without a stroke colour of its own the border takes the text colour
    expect(readAnnotation(doc, 0, 0)).toMatchObject({ color: NAVY, interiorColor: null });
    updateAnnotation(doc, 0, 0, { interiorColor: FILL });
    updateAnnotation(doc, 0, 0, { color: STROKE });
    // a new font size rewrites /DA, and the stroke stays
    updateAnnotation(doc, 0, 0, { fontSize: 20 });
    await reopened(doc, (saved, text) => {
      const pixel = pixels(saved);
      expect(pixel(370, 610)).toEqual([255, 243, 196]);
      expect(pixel(290, 660)).toEqual([200, 0, 0]);
      expect(pixel(190, 630)).toEqual([200, 0, 0]);
      expect(hasNavyText(pixel)).toBe(true);
      expect(text).toMatch(/\/DA ?\(0\.7843 0 0 RG 0 0 \.50196081 rg \/Helv 20 Tf\)/);
      expect(readAnnotation(saved, 0, 0)).toMatchObject({ color: STROKE, interiorColor: FILL });
    });
    updateAnnotation(doc, 0, 0, { interiorColor: null, color: null });
    await reopened(doc, (saved, text) => {
      const pixel = pixels(saved);
      expect(pixel(370, 610)).toEqual([255, 255, 255]);
      expect(pixel(290, 660)).toEqual([0, 0, 128]);
      expect(text).not.toMatch(/\/C ?\[/);
      expect(text).toMatch(/\/DA ?\(0 0 \.50196081 rg \/Helv 20 Tf\)/);
    });
  } finally {
    doc.dispose();
  }
});

it('a FreeText without a callout line draws its fill and keeps its border in the text colour', async () => {
  const doc = await PdfDocument.open(await makeFixture('blank'));
  try {
    createAnnotation(doc, 0, textBox({ color: STROKE, interiorColor: FILL }));
    updateAnnotation(doc, 0, 0, { color: STROKE });
    await reopened(doc, (saved, text) => {
      const pixel = pixels(saved);
      expect(pixel(370, 610)).toEqual([255, 243, 196]);
      expect(pixel(290, 659)).toEqual([0, 0, 128]);
      expect(hasNavyText(pixel)).toBe(true);
      expect(text).toMatch(/\/DA ?\(0 0 \.50196081 rg \/Helv 24 Tf\)/);
      const info = readAnnotation(saved, 0, 0);
      expect(info).toMatchObject({ color: NAVY, interiorColor: FILL });
      expect(info.callout).toBeUndefined();
    });
  } finally {
    doc.dispose();
  }
});
