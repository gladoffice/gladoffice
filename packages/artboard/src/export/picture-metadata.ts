// SPDX-License-Identifier: Apache-2.0
// The pictures of an export without what the camera wrote in them; the person's own document
// keeps it (docs/spec/office-hidden-data.md, Pictures in PDF, HTML and SVG exports).
import { dataUrlBytes, toBase64 } from '@gladoffice/platform/base64'

const PICTURE = /^data:image\/(?:jpe?g|png|webp|gif|tiff);base64,/i
const SVG = /^data:image\/svg\+xml[;,]/i
const BREAK = /&#(?:0*(?:9|1[03])|x0*[9ad]);/gi
/** a picture inside an SVG's text; some apps break its lines with character references */
const NESTED = new RegExp(`${PICTURE.source.slice(1)}(?:[\\w+/=\\s]+|${BREAK.source})+`, 'gi')

/** Cut the metadata of every picture the document holds as a data URL, in place. */
export async function stripPictures(doc: object): Promise<void> {
  const { stripPictureMetadata } = await import('@gladoffice/ooxml-repair/picture')
  const done = new Map<string, string>()
  const strip = (src: string): string => {
    if (SVG.test(src)) return stripSvg(src)
    const head = PICTURE.exec(src)?.[0]
    if (!head) return src
    try {
      const bytes = dataUrlBytes(src)
      const cut = stripPictureMetadata(bytes)
      return cut === bytes ? src : head + toBase64(cut)
    } catch {
      return src // not base64: no picture
    }
  }
  const stripSvg = (src: string) => {
    try {
      const svg = new TextDecoder().decode(dataUrlBytes(src))
      const cut = svg.replace(NESTED, (url) => strip(url.replace(BREAK, '')))
      return cut === svg
        ? src
        : `data:image/svg+xml;base64,${toBase64(new TextEncoder().encode(cut))}`
    } catch {
      return src
    }
  }
  const visit = (node: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(node)) {
      if (value && typeof value === 'object') visit(value as Record<string, unknown>)
      if (typeof value !== 'string' || !value.startsWith('data:')) continue
      if (!done.has(value)) done.set(value, strip(value))
      node[key] = done.get(value)
    }
  }
  visit(doc as Record<string, unknown>)
}
