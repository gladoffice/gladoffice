// SPDX-License-Identifier: Apache-2.0
// The pictures and videos of an export without what the camera wrote in them; the person's own
// document keeps it (docs/spec/office-hidden-data.md, Pictures in PDF, HTML and SVG exports).
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'

const VIDEO = /^data:video\/(?:mp4|quicktime|x-m4v)(?:;[^,]*)?;base64,/i

/** Cut the metadata of every picture, MP4 and MOV the document holds as a data URL, in place. */
export async function stripPictures(doc: object): Promise<void> {
  const { stripPictureUrl } = await import('@gladoffice/ooxml-repair/picture')
  const { stripVideoMetadata } = await import('@gladoffice/ooxml-repair/video')
  const strip = (src: string): string => {
    const head = VIDEO.exec(src)?.[0]
    if (!head) return stripPictureUrl(src)
    try {
      const bytes = fromBase64(src.slice(head.length))
      const cut = stripVideoMetadata(bytes)
      return cut === bytes ? src : head + toBase64(cut)
    } catch {
      return src // not base64: no video
    }
  }
  const done = new Map<string, string>()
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
