// SPDX-License-Identifier: Apache-2.0
// The pictures and videos of an export without what the camera wrote in them; the person's own
// document keeps it (docs/spec/office-hidden-data.md, Pictures in PDF, HTML and SVG exports).
import { jpegOrientation } from '@gladoffice/ooxml-repair/jpeg'
import { stripPictureUrl } from '@gladoffice/ooxml-repair/picture'
import { browserConvertPicture } from '@gladoffice/ooxml-repair/pictures'
import { stripVideoMetadata } from '@gladoffice/ooxml-repair/video'
import { blobToDataUrl, fromBase64, toBase64 } from '@gladoffice/platform/base64'
import type { ArtboardDocument, CanvasElement } from '../types'
import { plainCopy } from '../utils/plain-copy'
import type { Picture } from './pptx-file'

const VIDEO = /^data:video\/(?:mp4|quicktime|x-m4v)(?:;[^,]*)?;base64,/i

/** Every string in a document, its pictures' data URLs among them. */
export function stringsOf(node: unknown, found = new Set<string>()): Set<string> {
  if (typeof node === 'string') found.add(node)
  else if (node && typeof node === 'object')
    for (const v of Object.values(node)) stringsOf(v, found)
  return found
}

/** Cut the metadata of every picture, MP4 and MOV data URL of the document but `keep`, in place. */
export function stripPictures(doc: object, keep?: ReadonlySet<string>): void {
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
      if (!done.has(value)) done.set(value, keep?.has(value) ? value : strip(value))
      node[key] = done.get(value)
    }
  }
  visit(doc as Record<string, unknown>)
}

/** A photo the camera turned, drawn upright: not every reader applies its Exif orientation. */
export async function upright(picture: Picture): Promise<Picture> {
  if (picture?.ext !== 'jpg' || jpegOrientation(picture.bytes) === 1) return picture
  const bytes = await browserConvertPicture()?.(picture.bytes, 'image/jpeg', 'jpg')
  return bytes ? { bytes, ext: 'jpg' } : picture
}

/** what `inlineBlobImages` returned: a later step of the same export takes it as it is */
const inlined = new WeakSet<ArtboardDocument>()

/**
 * The document an export writes: blob: pictures and clips (just added, not yet saved) become
 * data URLs, and no picture but `keep` has its camera data (docs/spec/office-hidden-data.md)
 */
export async function inlineBlobImages(
  doc: ArtboardDocument,
  keep?: ReadonlySet<string>,
): Promise<ArtboardDocument> {
  if (inlined.has(doc)) return doc
  const out = plainCopy(doc)
  const jobs: Promise<void>[] = []
  const visit = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.type === 'group') visit(el.children)
      const inline = (src: string, set: (url: string) => void) =>
        jobs.push(
          fetch(src)
            .then((r) => r.blob())
            .then(blobToDataUrl)
            .then(set)
            .catch(() => undefined),
        )
      if (el.type === 'image' && el.src.startsWith('blob:')) inline(el.src, (url) => (el.src = url))
      if (el.type === 'media') {
        if (el.src.startsWith('blob:')) inline(el.src, (url) => (el.src = url))
        if (el.poster?.startsWith('blob:')) inline(el.poster, (url) => (el.poster = url))
      }
    }
  }
  for (const p of out.pages) visit(p.elements)
  await Promise.all(jobs)
  stripPictures(out, keep)
  inlined.add(out)
  return out
}
