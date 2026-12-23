// SPDX-License-Identifier: Apache-2.0
// Metadata segments of a JPEG (Exif, XMP, IPTC, comments, Content Credentials), found and cut
// without touching the coded picture (docs/spec/office-hidden-data.md, picture-metadata).

interface JpegMetadata {
  /** what the picture carries: Exif, GPS, XMP, IPTC, comment, C2PA */
  kinds: string[]
  /** the Exif orientation, when there is one */
  orientation?: number | undefined
}

interface Segment {
  marker: number
  start: number
  end: number
}

const ascii = (b: Uint8Array, at: number, text: string) => {
  for (let i = 0; i < text.length; i++) if (b[at + i] !== text.charCodeAt(i)) return false
  return true
}

/** The segments before the scan, or null when the bytes are not a JPEG this can read. */
function segments(b: Uint8Array): { list: Segment[]; scan: number } | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null
  const list: Segment[] = []
  let at = 2
  while (at + 4 <= b.length) {
    if (b[at] !== 0xff) return null
    const marker = b[at + 1]!
    if (marker === 0xff) {
      at++ // fill byte
      continue
    }
    if (marker === 0xda) return { list, scan: at }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      at += 2
      continue
    }
    const end = at + 2 + ((b[at + 2]! << 8) | b[at + 3]!)
    if (end > b.length) return null
    list.push({ marker, start: at, end })
    at = end
  }
  return null
}

export { segments as jpegSegments }

const isJumbf = (b: Uint8Array, s: Segment) => s.marker === 0xeb && ascii(b, s.start + 4, 'JP')
/** the JUMBF box instance an APP11 segment carries, the same in each segment of one box */
const boxOf = (b: Uint8Array, s: Segment) => (b[s.start + 6]! << 8) | b[s.start + 7]!

/**
 * The box instances of a JPEG's Content Credentials (C2PA): APP11 JUMBF segments whose first
 * segment labels its box `c2pa`; the box's other segments carry only the same instance.
 */
function c2paBoxes(b: Uint8Array, list: Segment[]): Set<number> {
  const boxes = new Set<number>()
  for (const s of list) {
    if (!isJumbf(b, s)) continue
    const head = b.subarray(s.start + 16, Math.min(s.end, s.start + 96))
    if (String.fromCharCode(...head).includes('c2pa')) boxes.add(boxOf(b, s))
  }
  return boxes
}

const kindOf = (
  b: Uint8Array,
  s: Segment,
  c2pa: Set<number> = new Set(),
): 'Exif' | 'XMP' | 'IPTC' | 'comment' | 'C2PA' | null => {
  const body = s.start + 4
  if (isJumbf(b, s) && c2pa.has(boxOf(b, s))) return 'C2PA'
  if (s.marker === 0xe1 && ascii(b, body, 'Exif\0')) return 'Exif'
  if (s.marker === 0xe1 && ascii(b, body, 'http://ns.adobe.com/x')) return 'XMP'
  if (s.marker === 0xed) return 'IPTC'
  if (s.marker === 0xfe) return 'comment'
  return null
}

/** Orientation and whether IFD0 points at GPS data, from an Exif segment. */
function readExif(
  b: Uint8Array,
  s: Segment,
): {
  orientation?: number | undefined
  orientationAt?: number | undefined
  little?: boolean
  gps: boolean
  onlyOrientation: boolean
} {
  const tiff = s.start + 10
  if (tiff + 8 > s.end) return { gps: false, onlyOrientation: false }
  const little = b[tiff] === 0x49
  const u16 = (at: number) => (little ? b[at]! | (b[at + 1]! << 8) : (b[at]! << 8) | b[at + 1]!)
  const u32 = (at: number) =>
    little ? (u16(at) | (u16(at + 2) << 16)) >>> 0 : ((u16(at) << 16) | u16(at + 2)) >>> 0
  const ifd = tiff + u32(tiff + 4)
  if (ifd + 2 > s.end) return { gps: false, onlyOrientation: false }
  let orientation: number | undefined
  let orientationAt: number | undefined
  let gps = false
  const count = u16(ifd)
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12
    if (entry + 12 > s.end) break
    const tag = u16(entry)
    if (tag === 0x0112) {
      orientationAt = entry + 8
      orientation = u16(orientationAt)
    }
    if (tag === 0x8825) gps = true
  }
  const next = ifd + 2 + count * 12
  // what stripping leaves (orientationExif): nothing to report
  const onlyOrientation =
    count === 1 && orientation !== undefined && next + 4 <= s.end && u32(next) === 0
  return { orientation, orientationAt, little, gps, onlyOrientation }
}

/** The metadata a JPEG carries; null for none (or not a JPEG). */
export function jpegMetadata(b: Uint8Array): JpegMetadata | null {
  const found = segments(b)
  if (!found) return null
  const kinds = new Set<string>()
  let orientation: number | undefined
  const c2pa = c2paBoxes(b, found.list)
  for (const s of found.list) {
    const kind = kindOf(b, s, c2pa)
    if (!kind) continue
    if (kind === 'Exif') {
      const exif = readExif(b, s)
      orientation ??= exif.orientation
      if (exif.onlyOrientation) continue
      if (exif.gps) kinds.add('GPS')
    }
    kinds.add(kind)
  }
  if (!kinds.size) return null
  const order = ['Exif', 'GPS', 'XMP', 'IPTC', 'comment', 'C2PA']
  return { kinds: order.filter((k) => kinds.has(k)), orientation }
}

/** The Exif orientation (1-8) of a JPEG; 1 when it has none */
export function jpegOrientation(b: Uint8Array): number {
  for (const s of segments(b)?.list ?? [])
    if (kindOf(b, s) === 'Exif') return readExif(b, s).orientation ?? 1
  return 1
}

// the a:xfrm turn that shows the stored pixels as Exif orientation n does (index n - 1):
// DrawingML flips first, then turns clockwise
const EXIF_TURNS = [
  [0, false, false],
  [0, true, false],
  [180, false, false],
  [0, false, true],
  [270, true, false],
  [90, false, false],
  [90, true, false],
  [270, false, false],
] as const

/**
 * A JPEG turned by its Exif orientation as bytes that read upright (only the orientation
 * value changes) and the DrawingML turn that shows them as the orientation did; null when
 * it is upright already.
 */
export function jpegUpright(
  b: Uint8Array,
): { bytes: Uint8Array; rotDeg: number; flipH: boolean; flipV: boolean } | null {
  for (const s of segments(b)?.list ?? []) {
    if (kindOf(b, s) !== 'Exif') continue
    const { orientation, orientationAt, little } = readExif(b, s)
    const turn = orientation && orientation > 1 ? EXIF_TURNS[orientation - 1] : undefined
    if (!turn || orientationAt === undefined) return null
    const bytes = b.slice()
    bytes[orientationAt] = little ? 1 : 0
    bytes[orientationAt + 1] = little ? 0 : 1
    return { bytes, rotDeg: turn[0], flipH: turn[1], flipV: turn[2] }
  }
  return null
}

/** A minimal big-endian Exif segment holding only the orientation. */
function orientationExif(orientation: number): Uint8Array {
  // prettier-ignore
  return Uint8Array.from([
    0xff, 0xe1, 0, 34,
    ...[0x45, 0x78, 0x69, 0x66, 0, 0], // Exif\0\0
    0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8,
    0, 1,
    0x01, 0x12, 0, 3, 0, 0, 0, 1, orientation >> 8, orientation & 255, 0, 0,
    0, 0, 0, 0,
  ])
}

/**
 * The JPEG without its metadata segments; an orientation other than upright stays as a
 * minimal Exif where the first metadata segment was. The same bytes when there is none.
 */
export function stripJpegMetadata(b: Uint8Array): Uint8Array {
  const found = segments(b)
  const meta = jpegMetadata(b)
  if (!found || !meta) return b
  const pieces: Uint8Array[] = [b.subarray(0, 2)]
  let placed = false
  const c2pa = c2paBoxes(b, found.list)
  for (const s of found.list) {
    if (!kindOf(b, s, c2pa)) {
      pieces.push(b.subarray(s.start, s.end))
      continue
    }
    if (!placed && meta.orientation && meta.orientation !== 1)
      pieces.push(orientationExif(meta.orientation))
    placed = true
  }
  pieces.push(b.subarray(found.scan))
  const out = new Uint8Array(pieces.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of pieces) {
    out.set(p, at)
    at += p.length
  }
  return out
}
