// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import { staticFormMark } from '@/app/forms/static-form-marks';
import { PdfDocument } from '@/engine/pdfium/document';
import {
  ANNOT,
  createAnnotation,
  deleteAnnotation,
  readAnnotations,
  updateAnnotation,
} from '@/engine/pdfium/annots';
import { readFields } from '@/engine/pdfium/forms';
import { renderPage } from '@/engine/pdfium/render';
import { makeFixture } from './helpers/fixtures';

it.each(['check', 'cross'] as const)(
  'flat-form %s is a transparent font-independent image stamp',
  (kind) => {
    const image = staticFormMark(kind);
    expect(image.width).toBe(96);
    expect(image.height).toBe(96);
    const alpha = Array.from(image.rgba!).filter((_, index) => index % 4 === 3);
    expect(alpha.filter((value) => value === 0).length).toBeGreaterThan(6000);
    expect(alpha.some((value) => value === 255)).toBe(true);
    expect(alpha.some((value) => value > 0 && value < 255)).toBe(true);
    expect(staticFormMark(kind).rgba).toEqual(image.rgba);
  },
);

it.each(['check', 'cross'] as const)(
  'PDF flat-form %s remains movable and removable after save/reopen without creating fields',
  async (kind) => {
    const doc = await PdfDocument.open(await makeFixture('blank'));
    createAnnotation(doc, 0, {
      subtype: ANNOT.STAMP,
      rect: { left: 100, bottom: 100, right: 130, top: 130 },
      image: staticFormMark(kind),
    });
    updateAnnotation(doc, 0, 0, { translate: { dx: 20, dy: 30 } });
    const reopened = await PdfDocument.open(doc.save());
    expect(readFields(reopened, 0)).toEqual([]);
    expect(readAnnotations(reopened, 0)[0]).toMatchObject({
      subtype: ANNOT.STAMP,
      rect: { left: 120, bottom: 130, right: 150, top: 160 },
    });
    const bitmap = renderPage(reopened, 0, { scale: 1 });
    let dark = 0;
    for (let y = 682; y < 712; y++)
      for (let x = 120; x < 150; x++) if (bitmap.data[(y * bitmap.width + x) * 4]! < 180) dark++;
    expect(dark).toBeGreaterThan(50);
    deleteAnnotation(reopened, 0, 0);
    const removed = await PdfDocument.open(reopened.save());
    expect(readAnnotations(removed, 0)).toEqual([]);
    doc.dispose();
    reopened.dispose();
    removed.dispose();
  },
);
