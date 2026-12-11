// SPDX-License-Identifier: Apache-2.0
/**
 * The picture codecs without the editor (`@gladoffice/image-editor/codec`), for batch
 * conversion (docs/spec/conversions.md, Batch images) and the other editors: open any
 * picture the editor opens, resize it as Image size does, and write it in a named format.
 * No editor UI is imported; each heavy format loads on its first use, as in the editor.
 */
import { canvasWrites, encodeLayers, icoBytes, type SaveType } from './codec'
import { withoutHiddenColour } from '@gladoffice/cutout/colour'
import type { Pixels } from './pixels'

export {
  decode,
  ICO_SIZES,
  QUALITY_START,
  type Decoded,
  type DecodeOptions,
  type LayerData,
} from './codec'
export { resizePixels } from './size/resize'
export type { Pixels, SaveType }

/** the formats a picture is written in, by name, and their types */
export const PICTURE_FORMATS = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  avif: 'image/avif',
  tiff: 'image/tiff',
  gif: 'image/gif',
  psd: 'image/vnd.adobe.photoshop',
  tga: 'image/x-tga',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
} as const satisfies Record<string, SaveType>
export type PictureFormat = keyof typeof PICTURE_FORMATS

/**
 * whether this browser writes `format`: WebP only where its canvas does (not Safari's);
 * `encodeAs` rejects with an error named WebpUnsupported elsewhere
 */
export async function canEncode(format: PictureFormat): Promise<boolean> {
  return format === 'webp' ? canvasWrites('image/webp') : true
}

/** `p` as a file of `format`; `quality` (1–100) for JPEG, WebP and AVIF (92, 92 and 80 when left out) */
export function encodeAs(p: Pixels, format: PictureFormat, quality?: number): Promise<Blob> {
  const type = PICTURE_FORMATS[format]
  return encodeLayers(
    [{ name: '', visible: true, opacity: 1, pixels: p }],
    p.width,
    p.height,
    type,
    quality,
  )
}

/** a TGA file of `p`: 32-bit run-length encoded (24-bit when opaque) */
export async function tgaBytes(p: Pixels): Promise<Uint8Array> {
  return (await import('./formats/tga')).encodeTga(withoutHiddenColour(p))
}

/** a 32-bit BGRA BMP of `p` */
export async function bmpBytes(p: Pixels): Promise<Uint8Array> {
  return (await import('./formats/bmp')).encodeBmp(withoutHiddenColour(p))
}

export { icoBytes }
