// SPDX-License-Identifier: Apache-2.0
// The metadata of a picture in any format GladOffice cuts it from (docs/spec/
// office-hidden-data.md, picture-metadata).
import { dataUrlBytes, toBase64 } from '@gladoffice/platform/base64'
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

const PICTURE = /^data:image\/(?:jpe?g|png|webp|gif|tiff);base64,/i
const SVG = /^data:image\/svg\+xml[;,]/i
const BREAK = /&#(?:0*(?:9|1[03])|x0*[9ad]);/gi
/** a picture inside an SVG's text; some apps break its lines with character references */
const NESTED = new RegExp(`${PICTURE.source.slice(1)}(?:[\\w+/=\\s]+|${BREAK.source})+`, 'gi')

/** A picture's data URL without its metadata, the photos inside an SVG's too; any other as it is. */
export function stripPictureUrl(src: string): string {
  const head = PICTURE.exec(src)?.[0]
  if (!head && !SVG.test(src)) return src
  try {
    const bytes = dataUrlBytes(src)
    if (head) {
      const cut = stripPictureMetadata(bytes)
      return cut === bytes ? src : head + toBase64(cut)
    }
    const svg = new TextDecoder().decode(bytes)
    const cut = svg.replace(NESTED, (url) => stripPictureUrl(url.replace(BREAK, '')))
    return cut === svg
      ? src
      : `data:image/svg+xml;base64,${toBase64(new TextEncoder().encode(cut))}`
  } catch {
    return src // not base64: no picture
  }
}

/** HTML or Markdown whose pictures (base64 data URLs) lost their metadata. */
export const stripPicturesIn = (text: string): string =>
  text.replace(/data:image\/(?:jpe?g|png|webp|gif|tiff|svg\+xml);base64,[\w+/=]+/gi, (url) =>
    stripPictureUrl(url),
  )
