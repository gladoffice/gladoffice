// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { addMeasurement, calibratedRatio, measurementValue } from '@/engine/measure';
import { PdfDocument } from '@/engine/pdfium/document';
import { readAnnotations } from '@/engine/pdfium/annots';
import { rotatePages } from '@/engine/pdfium/pages';
import { renderPage } from '@/engine/pdfium/render';
import { makeFixture } from './helpers/fixtures';
const square = [
  { x: 100, y: 100 },
  { x: 172, y: 100 },
  { x: 172, y: 172 },
  { x: 100, y: 172 },
];
describe('measurement', () => {
  it('uses physical units, calibration and squared area scale', () => {
    expect(
      measurementValue({ kind: 'distance', points: square.slice(0, 2), unit: 'mm', ratio: 1 }),
    ).toBeCloseTo(25.4);
    expect(
      measurementValue({ kind: 'perimeter', points: square, unit: 'in', ratio: 10 }),
    ).toBeCloseTo(40);
    expect(measurementValue({ kind: 'area', points: square, unit: 'in', ratio: 10 })).toBeCloseTo(
      100,
    );
    expect(calibratedRatio(square.slice(0, 2), 254, 'mm')).toBeCloseTo(10);
    expect(() =>
      measurementValue({
        kind: 'area',
        points: [square[0]!, square[2]!, square[1]!, square[3]!],
        unit: 'in',
        ratio: 1,
      }),
    ).toThrow('cross');
    expect(() => calibratedRatio([square[0]!, square[0]!], 10, 'in')).toThrow();
  });
  it.each([0, 1, 2, 3] as const)(
    'persists measurements and horizontal labels on rotation %i',
    async (rotation) => {
      const doc = await PdfDocument.open(await makeFixture('text'));
      rotatePages(doc, [0], rotation);
      const before = renderPage(doc, 0, { scale: 1 });
      addMeasurement(doc, 0, {
        kind: 'distance',
        points: square.slice(0, 2),
        unit: 'in',
        ratio: 10,
      });
      const reopened = await PdfDocument.open(doc.save());
      const annotations = readAnnotations(reopened, 0);
      expect(annotations).toHaveLength(2);
      expect(annotations[0]!.contents).toContain('10 in');
      expect(annotations[0]!.contents).toContain('Scale 1:10');
      expect(annotations[1]!.hasAppearance).toBe(true);
      const after = renderPage(reopened, 0, { scale: 1 });
      let addedInk = 0;
      for (let y = 76; y < 95; y++)
        for (let x = 98; x < 160; x++) {
          const i = (y * after.width + x) * 4;
          if (after.data[i]! + 20 < before.data[i]!) addedInk++;
        }
      expect(addedInk).toBeGreaterThan(20);
      doc.dispose();
      reopened.dispose();
    },
  );
});
