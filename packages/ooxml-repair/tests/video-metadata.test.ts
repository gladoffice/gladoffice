// SPDX-License-Identifier: Apache-2.0
// What a phone writes beside the film (docs/spec/office-hidden-data.md, Pictures in PDF, HTML and
// SVG exports): cut with no byte moved.
import { expect, it } from 'vitest'
import { concat } from '@gladoffice/platform/png'
import { stripVideoMetadata } from '../src/hidden-data/video'

const latin = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0))
const u32 = (n: number) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]
type Part = string | number[] | Uint8Array
const join = (parts: Part[]) => concat(parts.map((p) => (typeof p === 'string' ? latin(p) : p)))
const box = (type: string, ...parts: Part[]) => {
  const body = join(parts)
  return join([u32(body.length + 8), type, body])
}
/** what a box of the same length becomes */
const free = (cut: Uint8Array) => box('free', new Uint8Array(cut.length - 8))

const FTYP = box('ftyp', 'isom', u32(0))
const MDAT = box('mdat', 'the film +48.8584 as it is')
const PLACE = '+48.8584+002.2945+035/'
const XYZ = box('\xa9xyz', [0, PLACE.length, 0x15, 0xc7], PLACE)
/** QuickTime's keys as an iPhone writes them, in a `meta` without a version */
const KEYS = box(
  'meta',
  box('hdlr', u32(0), u32(0), 'mdta', new Uint8Array(13)),
  box('keys', u32(0), u32(1), box('mdta', 'com.apple.quicktime.location.ISO6709')),
  box('ilst', join([u32(16 + 8 + PLACE.length), u32(1), box('data', u32(1), u32(0), PLACE)])),
)
const track = (...parts: Part[]) => box('trak', box('tkhd', u32(0)), ...parts)
/** the film before and after its index: `stco` counts from the file's start either way */
const film = (...moov: Uint8Array[]) => [
  concat([FTYP, box('moov', box('mvhd', u32(0)), ...moov), MDAT]),
  concat([FTYP, MDAT, box('moov', box('mvhd', u32(0)), ...moov)]),
]

it('the location goes from user data and QuickTime keys, and no byte moves', () => {
  const udta = box('udta', XYZ, box('loci', PLACE), u32(0))
  const wanted = film(track(), free(udta), free(KEYS))
  film(track(), udta, KEYS).forEach((video, i) => {
    const before = video.slice()
    expect(stripVideoMetadata(video)).toEqual(wanted[i])
    expect(video).toEqual(before) // the caller's own bytes stay
  })
})

it("a track's location goes, its name and what follows stay", () => {
  const name = box('name', 'Main')
  const [video] = film(track(box('udta', name, XYZ, name, u32(0)), KEYS), track())
  const [wanted] = film(track(box('udta', name, free(XYZ), name, u32(0)), free(KEYS)), track())
  expect(stripVideoMetadata(video!)).toEqual(wanted)
})

it('the recording dates go from the headers of the film, its tracks and their media', () => {
  const dated = (made: number[], changed: number[], version: number) => {
    const header = (type: string) => box(type, [version, 0, 0, 7], made, changed, 'the rest')
    const day = box('udta', box('\xa9day', '2026-12-31'), box('name', 'Main'))
    return concat([
      FTYP,
      box('moov', header('mvhd'), box('trak', header('tkhd'), box('mdia', header('mdhd')), day)),
      MDAT,
    ])
  }
  const gone = (video: Uint8Array) => {
    const text = latin('\xa9day2026-12-31')
    const at = Buffer.from(video).indexOf(text)
    video.set(latin('free'), at)
    video.fill(0, at + 4, at + text.length)
    return video
  }
  const [made, changed] = [u32(3_800_000_000), u32(3_800_000_001)]
  expect(stripVideoMetadata(dated(made, changed, 0))).toEqual(gone(dated(u32(0), u32(0), 0)))
  const long = (n: number[]) => [...u32(0), ...n]
  expect(stripVideoMetadata(dated(long(made), long(changed), 1))).toEqual(
    gone(dated(long(u32(0)), long(u32(0)), 1)),
  )
})

it('an XMP box goes, another UUID box stays, and a box with a 64-bit size is read', () => {
  const id = Uint8Array.from('be7acfcb97a942e89c71999491e3afac'.match(/../g)!, (h) =>
    parseInt(h, 16),
  )
  const xmp = box('uuid', id, '<exif:GPSLatitude>')
  const other = box('uuid', new Uint8Array(16), 'other')
  const long = join([u32(1), 'mdat', u32(0), u32(20), 'FILM'])
  expect(stripVideoMetadata(concat([FTYP, long, other, xmp]))).toEqual(
    concat([FTYP, long, other, free(xmp)]),
  )
})

it('a video without metadata, another format and a cut file come back as they are', () => {
  const [plain] = film(track())
  const webm = Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4, 5, 6, 7, 8])
  const cut = concat([FTYP, box('moov', KEYS).subarray(0, -9)])
  const endless = concat([FTYP, u32(0), latin('mdat'), latin('udta')])
  for (const b of [plain!, webm, cut, endless, new Uint8Array(0)])
    expect(stripVideoMetadata(b)).toBe(b)
})
