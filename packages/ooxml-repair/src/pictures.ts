// SPDX-License-Identifier: Apache-2.0
// Pictures rule (docs/spec/architecture.md, Office compatibility on save): a WebP or AVIF
// media part becomes a JPEG or PNG, since Office before Microsoft 365 cannot open them.
// Decoding is the caller's (`ConvertPicture`): the browser default draws on a canvas, the
// CLI uses its local browser.
import { attr, children, parse, serialize, setAttr, touch } from './xml'

/** The picture as PNG or JPEG bytes, or null when it cannot be read (it stays as it is). */
export type ConvertPicture = (
  bytes: Uint8Array,
  mime: string,
  /** what to write: `scan` means JPEG when every pixel is opaque, else PNG */
  format: PictureFormat,
  /** the most pixels to draw (pictureFit); then the pixels decide, and a JPEG is quality 0.85 */
  fit?: PixelSize,
) => Promise<Uint8Array | null>

export interface PixelSize {
  width: number
  height: number
}

/**
 * The size an inserted picture is drawn at: twice its displayed size, when it is larger than
 * that (docs/spec/architecture.md, Office compatibility on save, pictures); else null.
 */
export function pictureFit(natural: PixelSize, shown: PixelSize): PixelSize | null {
  const fit = { width: Math.round(shown.width * 2), height: Math.round(shown.height * 2) }
  return natural.width > fit.width || natural.height > fit.height ? fit : null
}

/** `jpg`, `png`, or `scan` when only the pixels can tell (AVIF) */
export type PictureFormat = 'jpg' | 'png' | 'scan'

/** a part name Office before Microsoft 365 cannot show */
export const CONVERTED_PICTURE = /\.(webp|avif)$/i

const ascii = (b: Uint8Array, at: number, n: number) =>
  String.fromCharCode(...b.subarray(at, at + n))

/**
 * What a picture becomes: an opaque lossy WebP a JPEG (quality 0.92), a lossless or
 * transparent one a PNG; an AVIF's pixels decide.
 */
export function pictureFormat(bytes: Uint8Array): PictureFormat {
  if (bytes.length < 21 || ascii(bytes, 0, 4) !== 'RIFF' || ascii(bytes, 8, 4) !== 'WEBP')
    return 'scan'
  const first = ascii(bytes, 12, 4)
  if (first === 'VP8 ') return 'jpg'
  if (first === 'VP8L') return 'png'
  // VP8X: flags byte 20, alpha 0x10; a lossless frame inside is a PNG too
  if (first === 'VP8X') {
    if (bytes[20]! & 0x10) return 'png'
    for (let at = 30; at + 8 <= bytes.length;) {
      const id = ascii(bytes, at, 4)
      if (id === 'VP8L') return 'png'
      if (id === 'VP8 ') return 'jpg'
      const size =
        bytes[at + 4]! | (bytes[at + 5]! << 8) | (bytes[at + 6]! << 16) | (bytes[at + 7]! << 24)
      at += 8 + size + (size & 1)
      if (id === 'ANMF') at -= size + (size & 1) - 16 // frames nest their image chunks
    }
  }
  return 'scan'
}

/** whether a JPEG (FF D8) or a PNG came back */
const extOf = (bytes: Uint8Array) => (bytes[0] === 0xff && bytes[1] === 0xd8 ? 'jpg' : 'png')

/**
 * The browser's decoder: `createImageBitmap` and `OffscreenCanvas` (pages and workers);
 * null where they are missing (Node).
 */
export function browserConvertPicture(): ConvertPicture | null {
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') return null
  // the CLI runs this function's source in its local browser: it uses nothing from the module
  return async (bytes, mime, format, fit) => {
    try {
      const bitmap = await createImageBitmap(new Blob([bytes.slice()], { type: mime }))
      const scale = fit ? Math.min(1, fit.width / bitmap.width, fit.height / bitmap.height) : 1
      const canvas = new OffscreenCanvas(
        Math.max(1, Math.round(bitmap.width * scale)),
        Math.max(1, Math.round(bitmap.height * scale)),
      )
      const ctx = canvas.getContext('2d')!
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      bitmap.close()
      let jpeg = format === 'jpg' && !fit
      if (format === 'scan' || fit) {
        const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data
        jpeg = true
        for (let i = 3; i < px.length; i += 4)
          if (px[i] !== 255) {
            jpeg = false
            break
          }
      }
      let blob = await canvas.convertToBlob(
        jpeg ? { type: 'image/jpeg', quality: fit ? 0.85 : 0.92 } : { type: 'image/png' },
      )
      // a PNG stays a PNG unless the JPEG is at most half its size: line art and screenshots
      // (few colours) are small as PNG and blur as JPEG
      if (jpeg && fit && mime === 'image/png') {
        const png = await canvas.convertToBlob({ type: 'image/png' })
        if (png.size <= blob.size * 2) blob = png
      }
      return new Uint8Array(await blob.arrayBuffer())
    } catch {
      return null
    }
  }
}

/**
 * A picture the browser draws as the JPEG or PNG an Office file holds (a WebP or AVIF on its way
 * into a document); null when it cannot be read.
 */
export async function officePicture(
  bytes: Uint8Array,
  mime: string,
  format = pictureFormat(bytes),
  fit?: PixelSize,
): Promise<{ bytes: Uint8Array; mime: 'image/jpeg' | 'image/png' } | null> {
  const drawn = await browserConvertPicture()?.(bytes, mime, format, fit)
  return drawn ? { bytes: drawn, mime: extOf(drawn) === 'jpg' ? 'image/jpeg' : 'image/png' } : null
}

/** the part a relationship target names, from the .rels part that holds it */
function targetPart(relsPart: string, target: string): string {
  let t = target.split('#')[0]!
  try {
    t = decodeURIComponent(t)
  } catch {
    /* a literal % */
  }
  if (t.startsWith('/')) return t.slice(1)
  const base = relsPart
    .replace(/_rels\/[^/]*\.rels$/, '')
    .split('/')
    .filter(Boolean)
  for (const seg of t.split('/')) {
    if (seg === '..') base.pop()
    else if (seg && seg !== '.') base.push(seg)
  }
  return base.join('/')
}

/**
 * The package's WebP and AVIF parts converted: `names` (all part names, in order) and
 * `parts` (their bytes) are updated in place, each converted part under its new name and
 * every relationship to it re-pointed. Returns the names of the parts it wrote; content
 * types are left to the package rule, which runs after.
 */
export async function convertPictures(
  names: string[],
  parts: Record<string, Uint8Array>,
  convert: ConvertPicture,
): Promise<string[]> {
  const renamed = new Map<string, string>()
  const taken = new Set(names.map((n) => n.toLowerCase()))
  for (const name of names) {
    const ext = CONVERTED_PICTURE.exec(name)?.[1]?.toLowerCase()
    const bytes = parts[name]
    if (!ext || !bytes?.length) continue
    const out = await convert(
      bytes,
      `image/${ext}` as 'image/webp' | 'image/avif',
      pictureFormat(bytes),
    )
    if (!out?.length) continue
    const stem = name.slice(0, -ext.length - 1)
    let next = `${stem}.${extOf(out)}`
    for (let i = 1; taken.has(next.toLowerCase()); i++) next = `${stem}-${i}.${extOf(out)}`
    taken.add(next.toLowerCase())
    renamed.set(name, next)
    delete parts[name]
    parts[next] = out
  }
  if (renamed.size === 0) return []
  const written = [...renamed.values()]
  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  for (const rels of names.filter((n) => n.endsWith('.rels'))) {
    const doc = parts[rels] && parse(decoder.decode(parts[rels]))
    if (!doc) continue
    let dirty = false
    for (const r of children(doc.root).filter((el) => el.name.endsWith('Relationship'))) {
      if (attr(r, 'TargetMode') === 'External') continue
      const target = attr(r, 'Target') ?? ''
      const next = renamed.get(targetPart(rels, target))
      if (!next) continue
      setAttr(
        r,
        'Target',
        target.slice(0, target.lastIndexOf('/') + 1) + next.slice(next.lastIndexOf('/') + 1),
      )
      dirty = true
    }
    if (!dirty) continue
    touch(doc.root)
    parts[rels] = encoder.encode(doc.head + serialize(doc.root))
    written.push(rels)
  }
  for (let i = 0; i < names.length; i++) names[i] = renamed.get(names[i]!) ?? names[i]!
  return written
}
