// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { applyAffine } from '@/engine/text/model/affine';
import {
  cropImagePixels,
  cropImageMatrix,
  opacityImagePixels,
  cutoutImagePixels,
  signatureInkPixels,
} from '@/app/editor/image-tools-pixels';

const source = {
  width: 4,
  height: 4,
  rgba: new Uint8Array(Array.from({ length: 64 }, (_, i) => i)),
};

describe('PDF image pixel tools', () => {
  it.each([
    { a: 80, b: 0, c: 0, d: 120, e: 20, f: 40 },
    { a: 0, b: 80, c: -120, d: 0, e: 200, f: 40 },
    { a: -80, b: 0, c: 35, d: 120, e: 200, f: 40 },
  ])('PDF crop keeps source pixels under the full affine placement: %j', (matrix) => {
    const rect = { x: 1, y: 0, width: 2, height: 3 };
    const before = source.rgba.slice();
    const pixels = cropImagePixels(source, rect);
    expect(pixels.width).toBe(2);
    expect(pixels.height).toBe(3);
    expect([...pixels.rgba]).toEqual([
      ...source.rgba.slice(4, 12),
      ...source.rgba.slice(20, 28),
      ...source.rgba.slice(36, 44),
    ]);
    const cropped = cropImageMatrix(matrix, source, rect);
    for (const [u, v] of [
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ]) {
      expect(applyAffine(cropped, u, v)).toEqual(
        applyAffine(matrix, 0.25 + 0.5 * u, 0.25 + 0.75 * v),
      );
    }
    expect(source.rgba).toEqual(before);
  });

  it.each([
    { x: -1, y: 0, width: 2, height: 2 },
    { x: 0, y: 0, width: 0, height: 2 },
    { x: 3, y: 0, width: 2, height: 2 },
    { x: 0.5, y: 0, width: 2, height: 2 },
    { x: 0, y: Number.NaN, width: 2, height: 2 },
  ])('rejects invalid pixel crop rectangles: %j', (rect) => {
    expect(() => cropImagePixels(source, rect)).toThrow();
  });

  it('PDF opacity previews multiply original alpha without compounding', () => {
    const image = {
      width: 3,
      height: 1,
      rgba: new Uint8Array([10, 20, 30, 255, 40, 50, 60, 128, 70, 80, 90, 0]),
    };
    expect([...opacityImagePixels(image, 50).rgba]).toEqual([
      10, 20, 30, 128, 40, 50, 60, 64, 70, 80, 90, 0,
    ]);
    expect([...opacityImagePixels(image, 75).rgba]).toEqual([
      10, 20, 30, 191, 40, 50, 60, 96, 70, 80, 90, 0,
    ]);
    expect(opacityImagePixels(image, 100).rgba).toEqual(image.rgba);
    expect([...opacityImagePixels(image, 0).rgba].filter((_, i) => i % 4 === 3)).toEqual([0, 0, 0]);
    expect(() => opacityImagePixels(image, Number.NaN)).toThrow();
  });

  it('PDF cutout removes only edge-connected background at the selected tolerance', () => {
    const image = { width: 5, height: 5, rgba: new Uint8Array(100).fill(255) };
    for (let y = 1; y < 4; y++)
      for (let x = 1; x < 4; x++) {
        const index = (y * 5 + x) * 4;
        image.rgba.set([0, 0, 0, 128], index);
      }
    image.rgba.set([255, 255, 255, 255], 48);
    image.rgba.set([220, 220, 220, 255], 28);
    const before = image.rgba.slice();
    const low = cutoutImagePixels(image, 0);
    expect(low.rgba[31]).toBe(255);
    expect(low.rgba[3]).toBe(0);
    expect(low.rgba[51]).toBe(255);
    expect(low.rgba[27]).toBe(128);
    expect(cutoutImagePixels(image, 20).rgba[31]).toBe(0);
    expect(image.rgba).toEqual(before);
  });

  it('PDF signature cleanup removes white paper while preserving transparent dark ink', () => {
    const image = {
      width: 5,
      height: 1,
      rgba: new Uint8Array([
        255, 255, 255, 255, 240, 240, 240, 128, 0, 0, 0, 64, 20, 20, 20, 0, 150, 150, 150, 128,
      ]),
    };
    const before = image.rgba.slice();
    const result = signatureInkPixels(image);
    expect([...result.rgba.slice(0, 16)]).toEqual([
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 64, 0, 0, 0, 0,
    ]);
    expect(result.rgba[19]).toBeGreaterThan(0);
    expect(result.rgba[19]).toBeLessThan(128);
    expect(image.rgba).toEqual(before);
  });
});
