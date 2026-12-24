// SPDX-License-Identifier: Apache-2.0
// The metadata of a picture in any format GladOffice cuts it from (docs/spec/
// office-hidden-data.md, picture-metadata).
import { gifMetadata, stripGifMetadata } from './gif'
import { jpegMetadata, stripJpegMetadata } from './jpeg'
import { pngMetadata, stripPngMetadata } from './png'
import { stripTiffMetadata, tiffMetadata } from './tiff'
import { stripWebpMetadata, webpMetadata } from './webp'

// each reader checks the picture's signature: a picture may be stored under any name (`image1.bin`)
const FORMATS = [
  { meta: jpegMetadata, strip: stripJpegMetadata },
  { meta: pngMetadata, strip: stripPngMetadata },
  { meta: webpMetadata, strip: stripWebpMetadata },
  { meta: gifMetadata, strip: stripGifMetadata },
  { meta: tiffMetadata, strip: stripTiffMetadata },
]

/** What metadata a picture carries, and how to cut it; null for none. */
export function pictureKinds(b: Uint8Array) {
  for (const { meta, strip } of FORMATS) {
    const kinds = meta(b)?.kinds
    if (kinds) return { kinds, strip }
  }
  return null
}

/** The picture without its metadata; the same bytes when it has none. */
export const stripPictureMetadata = (b: Uint8Array): Uint8Array => pictureKinds(b)?.strip(b) ?? b
