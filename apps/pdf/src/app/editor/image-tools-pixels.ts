// SPDX-License-Identifier: Apache-2.0
import { removeBackground } from '@gladoffice/cutout/colour';
import type { ImagePixels } from '@/engine/text/util/imagePixels';
import type { Affine } from '@/engine/text/types';
import { composeAffine } from '@/engine/text/model/affine';

export interface PixelCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

function checkImage(image: ImagePixels): void {
  if (
    !Number.isSafeInteger(image.width) ||
    !Number.isSafeInteger(image.height) ||
    image.width <= 0 ||
    image.height <= 0 ||
    image.rgba.length !== image.width * image.height * 4
  )
    throw new Error('Invalid image pixels');
}

function checkCrop(image: Pick<ImagePixels, 'width' | 'height'>, rect: PixelCrop): void {
  if (
    ![rect.x, rect.y, rect.width, rect.height].every(Number.isSafeInteger) ||
    rect.x < 0 ||
    rect.y < 0 ||
    rect.width < 1 ||
    rect.height < 1 ||
    rect.x + rect.width > image.width ||
    rect.y + rect.height > image.height
  )
    throw new Error('Invalid image crop');
}

function percentage(value: number): number {
  if (!Number.isFinite(value)) throw new Error('Invalid image percentage');
  return Math.max(0, Math.min(100, value));
}

export function cropImagePixels(image: ImagePixels, rect: PixelCrop): ImagePixels {
  checkImage(image);
  checkCrop(image, rect);
  const rgba = new Uint8Array(rect.width * rect.height * 4);
  for (let y = 0; y < rect.height; y++) {
    const start = ((rect.y + y) * image.width + rect.x) * 4;
    rgba.set(image.rgba.subarray(start, start + rect.width * 4), y * rect.width * 4);
  }
  return { rgba, width: rect.width, height: rect.height };
}

/** Pixel rows run down; the image unit square in PDF coordinates runs up. */
export function cropImageMatrix(
  matrix: Affine,
  image: Pick<ImagePixels, 'width' | 'height'>,
  rect: PixelCrop,
): Affine {
  checkCrop(image, rect);
  return composeAffine(matrix, {
    a: rect.width / image.width,
    b: 0,
    c: 0,
    d: rect.height / image.height,
    e: rect.x / image.width,
    f: 1 - (rect.y + rect.height) / image.height,
  });
}

export function opacityImagePixels(image: ImagePixels, opacity: number): ImagePixels {
  checkImage(image);
  const factor = percentage(opacity) / 100;
  const rgba = image.rgba.slice();
  for (let i = 3; i < rgba.length; i += 4) rgba[i] = Math.round(rgba[i] * factor);
  return { ...image, rgba };
}

export function cutoutImagePixels(image: ImagePixels, tolerance: number): ImagePixels {
  checkImage(image);
  const pixels = {
    width: image.width,
    height: image.height,
    data: new Uint8ClampedArray(image.rgba),
  };
  const value = percentage(tolerance);
  const colors = new Set<string>();
  for (const p of [
    0,
    image.width - 1,
    (image.height - 1) * image.width,
    image.width * image.height - 1,
  ]) {
    const color: [number, number, number] = [
      image.rgba[p * 4],
      image.rgba[p * 4 + 1],
      image.rgba[p * 4 + 2],
    ];
    const key = color.join(',');
    if (colors.has(key)) continue;
    colors.add(key);
    removeBackground(pixels, color, value);
  }
  return { ...image, rgba: new Uint8Array(pixels.data.buffer) };
}

/** Preserve anti-aliased dark ink and multiply its coverage by the existing alpha. */
export function signatureInkPixels(image: ImagePixels): ImagePixels {
  checkImage(image);
  const rgba = image.rgba.slice();
  for (let i = 0; i < rgba.length; i += 4) {
    const luminance = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
    const coverage = Math.max(0, Math.min(1, (200 - luminance) / 80));
    rgba[i] = rgba[i + 1] = rgba[i + 2] = 0;
    rgba[i + 3] = Math.round(rgba[i + 3] * coverage);
  }
  return { ...image, rgba };
}
