// SPDX-License-Identifier: Apache-2.0
// Picture metadata beside the segments (docs/spec/office-hidden-data.md, picture-metadata)
import { expect, it } from 'vitest'
import { concat, pngChunk, PNG_SIGNATURE } from '@gladoffice/platform/png'
import { jpegMetadata, jpegOrientation, stripJpegMetadata } from '../src/hidden-data/jpeg'
import { pngMetadata, stripPngMetadata } from '../src/hidden-data/png'
import { stripWebpMetadata, webpMetadata } from '../src/hidden-data/webp'

const bytes = (text: string) => new TextEncoder().encode(text)
const segment = (marker: number, body: Uint8Array) =>
  concat([[0xff, marker, 0, body.length + 2], body])
// a header, a scan with a stuffed byte and a restart marker, a second scan, the end
const HEAD = [0xff, 0xd8]
const SCANS = [
  ...[0xff, 0xda, 0, 4, 0xff, 0xd9, 1, 0xff, 0, 2, 0xff, 0xd0, 3],
  ...[0xff, 0xc4, 0, 4, 0xff, 0xd9, 0xff, 0xda, 0, 2, 4, 0xff, 0xff, 0xd9],
]
const photo = (...segments: Uint8Array[]) => concat([HEAD, ...segments, SCANS])

it('a motion photo ends with its main picture: no video, no second picture, no index of them', () => {
  const mpf = segment(0xe2, bytes('MPF\0MM'))
  const icc = segment(0xe2, bytes('ICC_PROFILE\0'))
  const second = photo(segment(0xfe, bytes('SECOND-GPS')))
  const motion = concat([photo(mpf, icc), second, bytes('ftypmp42 VIDEO')])
  expect(jpegMetadata(motion)).toMatchObject({ kinds: ['MPF', 'appended data'] })
  expect(stripJpegMetadata(motion)).toEqual(photo(icc))
  expect(jpegMetadata(photo(icc))).toBeNull()
})

it('zeros after the end are no metadata, and a picture without an end keeps its bytes', () => {
  expect(jpegMetadata(concat([photo(), [0, 0, 0]]))).toBeNull()
  const cut = photo(segment(0xfe, bytes('note'))).subarray(0, -2)
  expect(stripJpegMetadata(cut)).toEqual(photo().subarray(0, -2))
})

/** a big-endian Exif whose first directory holds only the orientation */
const turned = (orientation: number) => [
  ...[0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1],
  ...[1, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0],
  ...[0, 0, 0, 0],
]
const png = (exif?: number[] | Uint8Array) =>
  concat([
    PNG_SIGNATURE,
    ...(exif ? [pngChunk('eXIf', exif)] : []),
    pngChunk('IDAT', [1]),
    pngChunk('IEND', []),
  ])

it('a PNG keeps the turn its Exif gives it and nothing else of it', () => {
  const more = concat([turned(6), bytes('CAMERA')])
  more[25] = 26 // another directory follows
  expect(pngMetadata(png(more))?.kinds).toEqual(['Exif'])
  expect(stripPngMetadata(png(more))).toEqual(png(turned(6)))
  expect(pngMetadata(png(turned(6)))).toBeNull()
  more[19] = 1
  expect(stripPngMetadata(png(more))).toEqual(png())
})

it('a WebP keeps the turn its Exif gives it and nothing else of it', () => {
  const chunk = (type: string, data: ArrayLike<number>) =>
    concat([bytes(type), [data.length, 0, 0, 0], Array.from(data), data.length % 2 ? [0] : []])
  const webp = (flags: number, ...extra: Uint8Array[]) => {
    const picture = [chunk('VP8X', [flags, 0, 0, 0, 0, 0, 0, 0, 0, 0]), chunk('VP8L', [0x2f, 1, 2])]
    const body = concat([bytes('WEBP'), ...picture, ...extra])
    return concat([bytes('RIFF'), [body.length, 0, 0, 0], body])
  }
  const xmp = chunk('XMP ', bytes('<GPS>'))
  const kept = webp(0x18, chunk('EXIF', turned(6)))
  const more = concat([turned(6), bytes('CAMERA!')])
  more[25] = 26 // another directory follows
  for (const exif of [more, concat([bytes('Exif\0\0'), more])]) {
    const photo = webp(0x1c, chunk('EXIF', exif), xmp)
    expect(webpMetadata(photo)?.kinds).toEqual(['Exif', 'XMP'])
    expect(stripWebpMetadata(photo)).toEqual(kept)
  }
  expect(webpMetadata(kept)).toBeNull()
  expect(stripWebpMetadata(webp(0x14, xmp))).toEqual(webp(0x10))
  more[19] = 1
  expect(stripWebpMetadata(webp(0x1c, chunk('EXIF', more), xmp))).toEqual(webp(0x10))
})

it('a PNG ends with its last chunk', () => {
  const more = concat([png([...turned(6).slice(0, -1), 26, 1]), bytes('CROPPED')])
  expect(pngMetadata(more)?.kinds).toEqual(['Exif', 'appended data'])
  expect(stripPngMetadata(more)).toEqual(png(turned(6)))
  expect(pngMetadata(concat([png(), [0, 0]]))).toBeNull()
})

it('only 1 to 8 are orientations', () => {
  for (const value of [0, 9]) {
    const file = photo(segment(0xe1, concat([bytes('Exif\0\0'), turned(value)])))
    expect(jpegOrientation(file)).toBe(1)
    expect(stripJpegMetadata(file)).toEqual(photo())
  }
})

it('the orientation of a stripped photo is still read', () => {
  const exif = segment(0xe1, concat([bytes('Exif\0\0'), turned(8)]))
  const note = segment(0xfe, bytes('note'))
  expect(jpegOrientation(stripJpegMetadata(photo(exif, note)))).toBe(8)
})
