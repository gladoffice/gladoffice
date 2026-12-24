// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
// Picking and decoding a replacement image. The toolbar renders in the
// workbench, a different React tree from the panel owning the file inputs.
import type { DecodedImage } from '@/engine/text/pdfiumBitmapUtils';
import { encodeJpegInBrowser } from '@/engine/text/util/jpegEncoder';

interface PickedImage {
  decoded: DecodedImage;
  /**
   * Present for JPEGs: the coded picture as it was, without its camera data; one its Exif
   * turns is coded again as it is seen, since PDF viewers ignore Exif.
   */
  jpegBytes?: Uint8Array;
}

export function pickImageFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.style.display = 'none';
    let settled = false;
    const done = (file: File | null): void => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(file);
    };
    input.addEventListener('change', () => done(input.files?.[0] ?? null));
    // No cancel event fires in older browsers, so the dialog closing without
    // a pick simply leaves the promise pending until the next focus.
    input.addEventListener('cancel', () => done(null));
    document.body.appendChild(input);
    input.click();
  });
}

export async function decodeImageForEmbed(file: File): Promise<PickedImage> {
  const decoded = await decodeToRgba(file);
  if (file.type === 'image/jpeg') {
    const { jpegOrientation, stripJpegMetadata } = await import('@gladoffice/ooxml-repair/jpeg');
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (jpegOrientation(bytes) === 1) return { decoded, jpegBytes: stripJpegMetadata(bytes) };
    const { rgba, width, height } = decoded;
    const upright = await encodeJpegInBrowser(rgba, width, height, 95);
    return upright ? { decoded, jpegBytes: upright } : { decoded };
  }
  return { decoded };
}

export function decodeToRgba(file: File): Promise<DecodedImage> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const width = img.naturalWidth || img.width;
        const height = img.naturalHeight || img.height;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas 2D context unavailable'));
          return;
        }
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, width, height);
        resolve({ rgba: new Uint8Array(data.data.buffer), width, height });
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode the selected image.'));
    };
    img.src = url;
  });
}
