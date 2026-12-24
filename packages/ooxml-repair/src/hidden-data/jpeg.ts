// SPDX-License-Identifier: Apache-2.0
// Metadata of a JPEG (Exif, XMP, IPTC, comments, Content Credentials, and what a motion photo
// has after its picture), found and cut without touching the coded picture
// (docs/spec/office-hidden-data.md, picture-metadata).

interface JpegMetadata {
  /** what the picture carries: KIND_ORDER */
  kinds: string[]
  /** the Exif orientation, when there is one */
  orientation?: number | undefined
}

const KIND_ORDER = ['Exif', 'GPS', 'XMP', 'IPTC', 'comment', 'C2PA', 'MPF', 'appended data']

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

/** Where the picture whose first scan is at `scan` ends; the file's end when it is cut short. */
function pictureEnd(b: Uint8Array, scan: number): number {
  let at = scan
  while ((at = b.indexOf(0xff, at)) >= 0 && at + 1 < b.length) {
    const marker = b[at + 1]!
    if (marker === 0xd9) return at + 2
    if (marker === 0xff)
      at++ // fill byte
    else if (marker <= 0x01 || (marker >= 0xd0 && marker <= 0xd7))
      at += 2 // in the coded data
    else at += 2 + ((b[at + 2]! << 8) | b[at + 3]!)
  }
  return b.length
}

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
): 'Exif' | 'XMP' | 'IPTC' | 'comment' | 'C2PA' | 'MPF' | null => {
  const body = s.start + 4
  if (isJumbf(b, s) && c2pa.has(boxOf(b, s))) return 'C2PA'
  if (s.marker === 0xe1 && ascii(b, body, 'Exif\0')) return 'Exif'
  if (s.marker === 0xe1 && ascii(b, body, 'http://ns.adobe.com/x')) return 'XMP'
  // the index of the pictures after the first one's end
  if (s.marker === 0xe2 && ascii(b, body, 'MPF\0')) return 'MPF'
  if (s.marker === 0xed) return 'IPTC'
  if (s.marker === 0xfe) return 'comment'
  return null
}

/** Orientation and whether IFD0 points at GPS data, from the Exif block between two offsets. */
export function readExif(
  b: Uint8Array,
  tiff: number,
  end: number,
): {
  orientation?: number | undefined
  orientationAt?: number | undefined
  little?: boolean
  gps: boolean
  onlyOrientation: boolean
} {
  if (tiff + 8 > end) return { gps: false, onlyOrientation: false }
  const little = b[tiff] === 0x49
  const u16 = (at: number) => (little ? b[at]! | (b[at + 1]! << 8) : (b[at]! << 8) | b[at + 1]!)
  const u32 = (at: number) =>
    little ? (u16(at) | (u16(at + 2) << 16)) >>> 0 : ((u16(at) << 16) | u16(at + 2)) >>> 0
  const ifd = tiff + u32(tiff + 4)
  if (ifd + 2 > end) return { gps: false, onlyOrientation: false }
  let orientation: number | undefined
  let orientationAt: number | undefined
  let gps = false
  const count = u16(ifd)
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12
    if (entry + 12 > end) break
    const tag = u16(entry)
    const value = u16(entry + 8)
    if (tag === 0x0112 && value >= 1 && value <= 8) {
      orientationAt = entry + 8
      orientation = value
    }
    if (tag === 0x8825) gps = true
  }
  const next = ifd + 2 + count * 12
  // what stripping leaves (orientationExif): nothing to report
  const onlyOrientation =
    count === 1 && orientation !== undefined && next + 4 <= end && u32(next) === 0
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
      const exif = readExif(b, s.start + 10, s.end)
      orientation ??= exif.orientation
      if (exif.onlyOrientation) continue
      if (exif.gps) kinds.add('GPS')
    }
    kinds.add(kind)
  }
  // some cameras pad the file with zeros
  if (b.subarray(pictureEnd(b, found.scan)).some((v) => v !== 0)) kinds.add('appended data')
  if (!kinds.size) return null
  return { kinds: KIND_ORDER.filter((k) => kinds.has(k)), orientation }
}

/** The Exif orientation (1-8) of a JPEG; 1 when it has none */
export function jpegOrientation(b: Uint8Array): number {
  for (const s of segments(b)?.list ?? [])
    if (kindOf(b, s) === 'Exif') return readExif(b, s.start + 10, s.end).orientation ?? 1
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

interface ExifTurn {
  rotDeg: number
  flipH: boolean
  flipV: boolean
}

/** The turn that shows stored pixels as an Exif orientation does; undefined when they are upright. */
export function exifTurn(orientation: number): ExifTurn | undefined {
  const turn = orientation > 1 ? EXIF_TURNS[orientation - 1] : undefined
  return turn && { rotDeg: turn[0], flipH: turn[1], flipV: turn[2] }
}

/**
 * A JPEG turned by its Exif orientation as bytes that read upright (only the orientation
 * value changes) and the DrawingML turn that shows them as the orientation did; null when
 * it is upright already.
 */
export function jpegUpright(b: Uint8Array): ({ bytes: Uint8Array } & ExifTurn) | null {
  for (const s of segments(b)?.list ?? []) {
    if (kindOf(b, s) !== 'Exif') continue
    const { orientation, orientationAt, little } = readExif(b, s.start + 10, s.end)
    const turn = exifTurn(orientation ?? 1)
    if (!turn || orientationAt === undefined) return null
    const bytes = b.slice()
    bytes[orientationAt] = little ? 1 : 0
    bytes[orientationAt + 1] = little ? 0 : 1
    return { bytes, ...turn }
  }
  return null
}

/** A minimal big-endian Exif block holding only the orientation. */
export function orientationExif(orientation: number): number[] {
  // prettier-ignore
  return [
    0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8,
    0, 1,
    0x01, 0x12, 0, 3, 0, 0, 0, 1, orientation >> 8, orientation & 255, 0, 0,
    0, 0, 0, 0,
  ]
}
// an APP1 segment's head: marker, length, Exif\0\0
const EXIF_HEAD = [0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0]

/**
 * The JPEG without its metadata segments and anything after its picture; an orientation other than upright stays as a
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
      pieces.push(Uint8Array.from([...EXIF_HEAD, ...orientationExif(meta.orientation)]))
    placed = true
  }
  pieces.push(b.subarray(found.scan, pictureEnd(b, found.scan)))
  const out = new Uint8Array(pieces.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of pieces) {
    out.set(p, at)
    at += p.length
  }
  return out
}
