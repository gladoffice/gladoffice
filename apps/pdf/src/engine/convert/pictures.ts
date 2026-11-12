// SPDX-License-Identifier: Apache-2.0
/**
 * Pictures the browser does not draw itself (docs/spec/conversions.md, 8. PDF): AVIF,
 * TIFF, HEIC/HEIF and PSD go through the picture editor's decoder, loaded only when such
 * a file comes; every other picture takes the browser's own path.
 */
import type { ImageInput } from './imagesToPdf';

/** A decoded picture, as the picture editor's `decode` gives its pixels. */
export interface PicturePixels {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
}
export type PictureDecoder = (picture: Blob) => Promise<PicturePixels>;

const DECODED_TYPES: Record<string, string> = {
  avif: 'image/avif',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  heic: 'image/heic',
  heif: 'image/heif',
  psd: 'image/vnd.adobe.photoshop',
};
/** The extensions that need the picture decoder. */
export const DECODED_PICTURE_EXTENSIONS = Object.keys(DECODED_TYPES);

/** One picture file as an engine image. */
export async function pictureToImage<F extends { name: string; bytes: Uint8Array }>(
  file: F,
  browser: (file: F) => Promise<ImageInput>,
  loadDecoder: () => Promise<PictureDecoder>,
): Promise<ImageInput> {
  const type = DECODED_TYPES[file.name.split('.').pop()?.toLowerCase() ?? ''];
  if (!type) return browser(file);
  const decode = await loadDecoder();
  const { width, height, data } = await decode(new Blob([file.bytes as BlobPart], { type }));
  return {
    name: file.name,
    width,
    height,
    rgba: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
  };
}
