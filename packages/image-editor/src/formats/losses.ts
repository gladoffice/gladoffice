// SPDX-License-Identifier: Apache-2.0
// What an opened picture file holds that a save in its own format drops (docs/spec/
// image-editor.md, What a file holds beside the picture), told by its bytes. A PSD's layers
// are checked where they are read (psd.ts).
import { jpegSegments } from '@gladoffice/ooxml-repair/jpeg'
import { webpChunks } from '@gladoffice/ooxml-repair/webp'
import { boxes } from './heif-boxes'
import { latin1 as text, Tiff, tiffAt, viewOf, type Entry } from './ifd'
import type { SaveType } from '../codec'
import type { SaveOptions } from './save-options'

/**
 * `colors`: outside sRGB, converted as the picture opens, and `hdr`, a phone photo's gain map:
 * said as the file opens, and Save goes in place. The others are content left out.
 */
export type Loss =
  | 'pages'
  | 'drawings'
  | 'frames'
  | 'layers'
  | 'bits'
  | 'cmyk'
  | 'metadata'
  | 'smartObjects'
  | 'effects'
  | 'blends'
  | 'masks'
  | 'clipping'
  | 'fill'
  | 'blendIf'
  | 'maskEdges'
  | 'outside'
  | 'adjustments'
  | 'adjustmentParts'
  | 'knockout'
  | 'artboards'
  | 'guides'
  | 'channels'
  | 'paths'
  | 'comps'
  | 'motion'
  | 'geo'
  | 'colors'
  | 'hdr'

/** the late string that names a loss: the app's notice and the command line use the same words */
export type LossKey = `loss${Capitalize<Exclude<Loss, 'colors' | 'hdr'>>}`

/** whether an ICC profile describes RGB samples */
export const isRgbProfile = (icc: Uint8Array) => text(icc, 16, 20) === 'RGB '

/** the red, green and blue of sRGB as every profile stores them (XYZ, D50) */
const SRGB = {
  rXYZ: [0.436, 0.222, 0.014],
  gXYZ: [0.385, 0.717, 0.097],
  bXYZ: [0.143, 0.061, 0.714],
}

/** what converting an ICC profile's colours to sRGB loses */
export function profileLoss(icc: Uint8Array): Loss[] {
  const space = text(icc, 16, 20)
  if (space === 'GRAY') return []
  if (space === 'CMYK') return ['cmyk']
  const view = viewOf(icc)
  const seen: Record<string, number[]> = {}
  for (let i = 0, n = Math.min(100, view.getUint32(128)); i < n; i++) {
    const at = 132 + i * 12
    const tag = text(icc, at, at + 4)
    if (!(tag in SRGB)) continue
    const value = view.getUint32(at + 4) + 8
    seen[tag] = [0, 4, 8].map((o) => view.getInt32(value + o) / 65536)
  }
  const same = Object.entries(SRGB).every(([tag, xyz]) =>
    xyz.every((v, i) => Math.abs((seen[tag]?.[i] ?? 9) - v) < 0.02),
  )
  return same ? [] : ['colors']
}

/** a JPEG's segments of `marker` whose body starts with `id` */
export const jpegParts = (b: Uint8Array, marker: number, id: string) =>
  (jpegSegments(b)?.list ?? []).filter(
    (s) => s.marker === marker && text(b, s.start + 4, s.start + 4 + id.length) === id,
  )
export const ICC_ID = 'ICC_PROFILE\0'
export const XMP_ID = 'http://ns.adobe.com/xap/1.0/\0'

/** a JPEG's ICC profile, joined from its APP2 segments */
function jpegProfile(b: Uint8Array): Uint8Array | null {
  const parts = jpegParts(b, 0xe2, ICC_ID)
    .sort((x, y) => b[x.start + 16]! - b[y.start + 16]!)
    .flatMap((s) => [...b.subarray(s.start + 18, s.end)])
  return parts.length ? Uint8Array.from(parts) : null
}

function jpeg(b: Uint8Array): Loss[] {
  const profile = jpegProfile(b)
  // the frame header (SOF0 to SOF15, without DHT, JPG and DAC): four components are CMYK
  const frame = jpegSegments(b)?.list.find(
    (s) => s.marker >= 0xc0 && s.marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(s.marker),
  )
  if (frame && b[frame.start + 9] === 4) return ['cmyk']
  const out = profile ? profileLoss(profile) : []
  // a phone's other files after the picture, told by its XMP
  const packet = jpegParts(b, 0xe1, XMP_ID)[0]
  const xmp = packet ? new TextDecoder().decode(b.subarray(packet.start, packet.end)) : ''
  if (/(?:MotionPhoto|MicroVideo)(?:=["']|>)1/.test(xmp)) out.push('motion')
  if (/hdrgm:|\bGainMap\b/.test(xmp) || jpegParts(b, 0xe2, 'urn:iso:std:iso:ts:21496').length)
    out.push('hdr')
  return out
}

function webp(b: Uint8Array): Loss[] {
  const icc = webpChunks(b)?.list.find((c) => c.type === 'ICCP')
  return icc ? profileLoss(b.subarray(icc.start + 8, icc.end)) : []
}

/** whether a WebP's picture, or a frame of its animation, is lossless */
export const losslessWebp = (b: Uint8Array): boolean =>
  !!webpChunks(b)?.list.some(
    // a frame's own chunks start after its 16 bytes of place and time
    (c) =>
      c.type === 'VP8L' || (c.type === 'ANMF' && text(b, c.start + 24, c.start + 28) === 'VP8L'),
  )

/**
 * what an opened file's bytes tell the editor (codec.ts, decode): its losses, and the save options
 * it was written with, which its Save starts with (Save options)
 */
export const toldBy = (b: Uint8Array): { loses: Loss[]; chosen?: [SaveType, SaveOptions][] } => {
  const sizes = [...new Set(icoSizes(b))].sort((x, y) => x - y)
  return {
    loses: lossesOf(b),
    ...(losslessWebp(b) ? { chosen: [['image/webp', { lossless: true }]] } : {}),
    ...(sizes.length ? { chosen: [['image/x-icon', { sizes }]] } : {}),
  }
}

/** the size of each drawing of an ICO; none for another file */
const icoSizes = (b: Uint8Array): number[] =>
  text(b, 0, 4) === '\0\0\x01\0'
    ? Array.from({ length: Math.min(b[4]!, 64) }, (_, i) => b[6 + i * 16] || 256)
    : []

/** the pages of a TIFF: its directories, without the reduced copies and masks of another page */
function pages(tiff: Tiff, first: number): Map<number, Entry>[] {
  const out: Map<number, Entry>[] = []
  const seen = new Set<number>()
  for (let at = first; at && !seen.has(at) && seen.size < 64;) {
    seen.add(at)
    const ifd = tiff.ifd(at)
    if (!ifd) break
    // NewSubfileType: 1 a reduced copy, 4 a transparency mask
    if (!((tiff.nums(ifd.entries.get(254))[0] ?? 0) & 5)) out.push(ifd.entries)
    at = ifd.next
  }
  return out
}

/** the TIFF page the editor opens (the largest: decodeTiff) and how many there are */
export function tiffPage(b: Uint8Array) {
  const head = tiffAt(b, 0)
  if (!head || head.tiff.u16(2) !== 42) return null
  const { tiff } = head
  const area = (e: Map<number, Entry>) =>
    (tiff.nums(e.get(256))[0] ?? 0) * (tiff.nums(e.get(257))[0] ?? 0)
  const all = pages(tiff, head.first)
  const page = all.reduce<Map<number, Entry> | undefined>(
    (best, next) => (!best || area(next) > area(best) ? next : best),
    undefined,
  )
  return page ? { tiff, page, count: all.length } : null
}

/** how a TIFF of 16 bits a sample holds its picture; none for one that is not read again here */
export function tiffLayout16(b: Uint8Array) {
  const read = tiffPage(b)
  if (!read) return undefined
  const first = (tag: number, none: number) => read.tiff.nums(read.page.get(tag))[0] ?? none
  const [photo, samples, alpha] = [first(262, 2), first(277, 1), first(338, 0)]
  const grey = photo === 0 || photo === 1
  const fits = grey
    ? samples === 1 || (samples === 2 && alpha > 0)
    : photo === 2 && (samples === 3 || samples === 4)
  const bits = read.tiff.nums(read.page.get(258))
  return fits &&
    bits.length &&
    bits.every((n) => n === 16) &&
    // whole numbers, a pixel's samples together, upright
    first(339, 1) === 1 &&
    (first(284, 1) === 1 || samples === 1) &&
    first(274, 1) === 1
    ? {
        channels: samples as 1 | 2 | 3 | 4,
        inverted: photo === 0,
        premultiplied: alpha === 1 && samples % 2 === 0,
      }
    : undefined
}

function tiff(b: Uint8Array): Loss[] {
  const read = tiffPage(b)
  if (!read) return []
  const { page, count } = read
  const out: Loss[] = count > 1 ? ['pages'] : []
  // Photoshop's ImageSourceData: the layers of a flattened page
  if (page.has(37724)) out.push('layers')
  if (read.tiff.nums(page.get(258)).some((bits) => bits > 8)) out.push('bits')
  if (read.tiff.nums(page.get(262))[0] === 5) out.push('cmyk')
  if (page.has(34665) || page.has(34853)) out.push('metadata')
  // GeoTIFF's pixel scale, points and matrix: true only for an uncut, unturned picture
  if ([33550, 33922, 34264].some((tag) => page.has(tag))) out.push('geo')
  return out
}

function avif(b: Uint8Array): Loss[] {
  const view = viewOf(b)
  const file = boxes(view, 0, b.length)
  const out: Loss[] = []
  if (text(b, 8, 12) === 'avis' || file.some((x) => x.type === 'moov')) out.push('frames')
  const meta = file.find((x) => x.type === 'meta')
  if (!meta) return out
  const parts = boxes(view, meta.start + 4, meta.end)
  const inside = (list: typeof parts, type: string, skip = 0) => {
    const box = list.find((x) => x.type === type)
    return box ? boxes(view, box.start + skip, box.end) : []
  }
  for (const p of inside(inside(parts, 'iprp'), 'ipco')) {
    // AV1CodecConfigurationRecord: high_bitdepth
    if (p.type === 'av1C' && b[p.start + 2]! & 0x40) out.push('bits')
    if (p.type !== 'colr') continue
    const kind = text(b, p.start, p.start + 4)
    if (kind === 'prof' || kind === 'rICC') out.push(...profileLoss(b.subarray(p.start + 4, p.end)))
    // nclx primaries wider than sRGB's: BT.2020, XYZ, DCI-P3 and Display P3
    else if (kind === 'nclx' && [9, 10, 11, 12].includes(view.getUint16(p.start + 4)))
      out.push('colors')
  }
  // the items' types: Exif, and XMP as a MIME item
  const items = parts.find((x) => x.type === 'iinf')
  if (items && /Exif|mime/.test(text(b, items.start, Math.min(items.end, items.start + 4096))))
    out.push('metadata')
  return out
}

/**
 * what saving over `b` drops; a PNG's colours, which only a browser converts, are told by its
 * profile (png-info.ts, pngLosses)
 */
export function lossesOf(b: Uint8Array): Loss[] {
  try {
    const found =
      b[0] === 0xff && b[1] === 0xd8
        ? jpeg(b)
        : text(b, 1, 4) === 'PNG'
          ? b[24] === 16
            ? (['bits'] as const)
            : []
          : text(b, 8, 12) === 'WEBP'
            ? webp(b)
            : /^ftypavi[fs]$/.test(text(b, 4, 12))
              ? avif(b)
              : icoSizes(b).length > 1
                ? (['drawings'] as const)
                : tiff(b)
    return [...new Set(found)]
  } catch {
    // a damaged part this cannot read: the picture still opens
    return []
  }
}
