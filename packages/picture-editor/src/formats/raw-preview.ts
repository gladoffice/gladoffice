// SPDX-License-Identifier: Apache-2.0
// Camera RAW in by its embedded JPEG preview (docs/spec/picture-editor.md, Full picture
// editor → Formats): the largest JPEG a DNG, CR2, NEF, ARW, ORF or RW2 (TIFF directories,
// their sub-directories and maker notes), a CR3 (ISO boxes) or a RAF (its header) carries.
// No RAW decoding.
import { Tiff, tiffAt, type Entry } from './ifd'

interface Found {
  start: number
  length: number
  area: number
}

/**
 * The largest embedded JPEG and the file's EXIF orientation (1–8; 1 when unknown), or null
 * when the file has none. The JPEG's own orientation tag is set to 1 in the bytes handed
 * back, so a decoder that honours it does not turn the picture a second time.
 */
export function rawPreview(bytes: Uint8Array): { jpeg: Uint8Array; orientation: number } | null {
  const found: Found[] = []
  const add = (start: number, length: number) => {
    const area = jpegArea(bytes, start, length)
    if (area > 0) found.push({ start, length, area })
  }
  const text = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to))
  let orientation = 0
  if (text(0, 15) === 'FUJIFILMCCD-RAW') {
    const view = new Tiff(bytes, false, 0)
    add(view.u32(84), view.u32(88))
  } else if (text(4, 8) === 'ftyp') orientation = fromBoxes(bytes, 0, bytes.length, add)
  else {
    const head = tiffAt(bytes, 0)
    if (!head) return null
    orientation = walk(head.tiff, head.first, add, new Set(), 0, false)
  }
  const best = found.reduce<Found | undefined>((a, b) => (!a || b.area > a.area || (b.area === a.area && b.length > a.length) ? b : a), undefined)
  if (!best) return null
  const jpeg = bytes.slice(best.start, best.start + best.length)
  const own = jpegOrientation(jpeg)
  if (own) {
    if (!(orientation >= 1 && orientation <= 8)) orientation = own.value
    jpeg[own.at] = own.le ? 1 : 0
    jpeg[own.at + 1] = own.le ? 0 : 1
  }
  return { jpeg, orientation: orientation >= 1 && orientation <= 8 ? orientation : 1 }
}

/**
 * Visits the IFD at `at` and those it points to, adding each JPEG it names; returns its
 * Orientation (0 when absent). `maker` is set inside a maker note.
 */
function walk(r: Tiff, at: number, add: (start: number, length: number) => void, seen: Set<number>, depth: number, maker: boolean): number {
  if (seen.has(at) || depth > 6 || seen.size > 64) return 0
  seen.add(at)
  const ifd = r.ifd(at)
  if (!ifd) return 0
  const get = (tag: number) => ifd.entries.get(tag)
  const num = (tag: number) => r.nums(get(tag))[0] ?? 0
  // JPEGInterchangeFormat / Length
  if (get(0x201)) add(r.base + num(0x201), num(0x202))
  // a JPEG strip (CR2's full-size picture, NEF's and DNG's previews); non-JPEG strips fail
  // the JPEG check
  const strips = r.nums(get(0x111))
  const counts = r.nums(get(0x117))
  if (strips.length && strips.length === counts.length) {
    let length = counts[0]!
    for (let i = 1; i < strips.length && strips[i] === strips[0]! + length; i++) length += counts[i]!
    add(r.base + strips[0]!, length)
  }
  // Panasonic's JpgFromRaw: the JPEG is the value itself
  const inline = get(0x2e)
  if (inline?.type === 7) add(inline.at, inline.count)
  // PreviewImageStart / Length (Olympus camera settings; 0x101 is ImageLength elsewhere)
  if (maker && get(0x101) && get(0x102)) add(r.base + num(0x101), num(0x102))

  const sub = (e?: Entry) => (!e ? [] : e.type === 7 ? [e.at] : r.nums(e).map((v) => r.base + v))
  const next: number[] = [...sub(get(0x14a)), ...sub(get(0x8769))]
  // the maker note's preview IFDs (Nikon 0x11; Olympus 0x2010–0x2050)
  if (maker) for (const tag of [0x11, 0x2010, 0x2020, 0x2030, 0x2040, 0x2050]) next.push(...sub(get(tag)))
  for (const to of next) walk(r, to, add, seen, depth + 1, maker)
  const note = get(0x927c)
  if (note && !maker) makerNote(r, note.at, add, seen, depth + 1)
  if (ifd.next && !maker) walk(r, ifd.next, add, seen, depth + 1, maker)
  const turn = get(0x112)
  return turn ? r.nums(turn)[0]! : 0
}

/** a maker note: its own header (Nikon, Olympus) or an IFD counted from the file's */
function makerNote(r: Tiff, at: number, add: (start: number, length: number) => void, seen: Set<number>, depth: number) {
  const text = (n: number) => String.fromCharCode(...r.bytes.subarray(at, at + n))
  if (text(6) === 'Nikon\0') {
    const head = tiffAt(r.bytes, at + 10)
    if (head) walk(head.tiff, head.first, add, seen, depth, true)
    return
  }
  // OLYMPUS\0 II 03 00 and OM SYSTEM\0\0\0 II 04 00: offsets from the note's start
  const own = text(8) === 'OLYMPUS\0' ? 8 : text(12) === 'OM SYSTEM\0\0\0' ? 12 : 0
  const order = String.fromCharCode(r.bytes[at + own] ?? 0, r.bytes[at + own + 1] ?? 0)
  if (own && (order === 'II' || order === 'MM'))
    return void walk(new Tiff(r.bytes, order === 'II', at), at + own + 4, add, seen, depth, true)
  const skip = text(6) === 'OLYMP\0' ? 8 : text(9) === 'SONY DSC ' || text(9) === 'Panasonic' ? 12 : 0
  walk(r, at + skip, add, seen, depth, true)
}

/** CR3: THMB and PRVW boxes and the JPEG track; returns the orientation in CMT1 */
function fromBoxes(bytes: Uint8Array, from: number, to: number, add: (start: number, length: number) => void, depth = 0): number {
  let orientation = 0
  const be32 = (at: number) => ((bytes[at]! << 24) >>> 0) + (bytes[at + 1]! << 16) + (bytes[at + 2]! << 8) + bytes[at + 3]!
  for (const { type, start, end } of boxes(bytes, from, to)) {
    if (type === 'moov' || type === 'trak' || type === 'mdia' || type === 'minf') {
      const inner = depth < 8 ? fromBoxes(bytes, start, end, add, depth + 1) : 0
      orientation ||= inner
    } else if (type === 'uuid' && depth < 8) {
      // children after the 16-byte id (Canon's), or after 8 more bytes (the preview's)
      const at = [start + 16, start + 24].find((a) => boxes(bytes, a, end).length)
      const inner = at === undefined ? 0 : fromBoxes(bytes, at, end, add, depth + 1)
      orientation ||= inner
    } else if (type === 'CMT1') {
      const head = tiffAt(bytes, start)
      const ifd = head?.tiff.ifd(head.first)
      orientation ||= (head && ifd && head.tiff.nums(ifd.entries.get(0x112))[0]) || 0
    } else if (type === 'THMB' || type === 'PRVW') {
      for (let at = start; at < Math.min(start + 32, end - 2); at++)
        if (bytes[at] === 0xff && bytes[at + 1] === 0xd8 && bytes[at + 2] === 0xff) {
          add(at, end - at)
          break
        }
    } else if (type === 'stbl') {
      // the track's first sample: its size (stsz) and offset (co64 or stco)
      let size = 0
      let offset = -1
      for (const b of boxes(bytes, start, end)) {
        if (b.type === 'stsz') size = be32(b.start + 4) || be32(b.start + 12)
        if (b.type === 'co64') offset = be32(b.start + 8) * 2 ** 32 + be32(b.start + 12)
        if (b.type === 'stco') offset = be32(b.start + 8)
      }
      if (size && offset >= 0) add(offset, size)
    }
  }
  return orientation
}

/** the boxes between `from` and `to`; empty when the first is not a box */
function boxes(bytes: Uint8Array, from: number, to: number) {
  const out: { type: string; start: number; end: number }[] = []
  const be32 = (at: number) => ((bytes[at]! << 24) >>> 0) + (bytes[at + 1]! << 16) + (bytes[at + 2]! << 8) + bytes[at + 3]!
  for (let at = from; at + 8 <= to && out.length < 256; ) {
    let size = be32(at)
    let header = 8
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8))
    if (!/^[\w ]{4}$/.test(type)) break
    if (size === 1) {
      if (at + 16 > to) break
      size = be32(at + 8) * 2 ** 32 + be32(at + 12)
      header = 16
    } else if (size === 0) size = to - at
    if (size < header || at + size > to) break
    out.push({ type, start: at + header, end: at + size })
    at += size
  }
  return out
}

/** the pixel area a JPEG at `start` declares, or 0 when it is not one a browser opens */
function jpegArea(bytes: Uint8Array, start: number, length: number): number {
  const end = start + length
  if (start < 0 || length < 4 || end > bytes.length) return 0
  if (bytes[start] !== 0xff || bytes[start + 1] !== 0xd8 || bytes[start + 2] !== 0xff) return 0
  for (let at = start + 2, n = 0; at + 4 <= end && n < 512; n++) {
    if (bytes[at] !== 0xff) return 0
    const marker = bytes[at + 1]!
    if (marker === 0xff) {
      at++
      continue
    }
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      // baseline, extended or progressive: the ones a browser decodes
      const h = (bytes[at + 5]! << 8) | bytes[at + 6]!
      const w = (bytes[at + 7]! << 8) | bytes[at + 8]!
      return w * Math.max(h, 1)
    }
    // another kind of frame (lossless, arithmetic) or the scan before any frame
    if ((marker >= 0xc3 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) || marker === 0xda)
      return 0
    at += 2 + ((bytes[at + 2]! << 8) | bytes[at + 3]!)
  }
  return 0
}

/** the orientation in a JPEG's EXIF and where its value is */
function jpegOrientation(jpeg: Uint8Array): { value: number; at: number; le: boolean } | null {
  for (let at = 2, n = 0; at + 4 <= jpeg.length && jpeg[at] === 0xff && n < 64; n++) {
    const marker = jpeg[at + 1]!
    if (marker === 0xda || (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)) return null
    const length = (jpeg[at + 2]! << 8) | jpeg[at + 3]!
    if (marker === 0xe1 && String.fromCharCode(...jpeg.subarray(at + 4, at + 10)) === 'Exif\0\0') {
      const head = tiffAt(jpeg, at + 10)
      const entry = head?.tiff.ifd(head.first)?.entries.get(0x112)
      if (!head || entry?.type !== 3) return null
      return { value: head.tiff.u16(entry.at), at: entry.at, le: head.tiff.le }
    }
    at += 2 + length
  }
  return null
}
