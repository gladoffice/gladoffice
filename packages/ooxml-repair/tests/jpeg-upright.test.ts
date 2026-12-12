// SPDX-License-Identifier: Apache-2.0
// docs/spec/architecture.md, Office compatibility on save, pictures: without a browser to draw
// it, an Exif-rotated JPEG is set upright and turned by its drawing instead.
import { expect, it } from 'vitest'
import { jpegOrientation, jpegUpright } from '../src/hidden-data/jpeg'

/** A JPEG whose Exif holds only the orientation, big- or little-endian. */
function jpeg(orientation: number, little = false): Uint8Array {
  const short = (n: number) => (little ? [n & 255, n >> 8] : [n >> 8, n & 255])
  const long = (n: number) => (little ? [n, 0, 0, 0] : [0, 0, 0, n])
  // prettier-ignore
  return Uint8Array.from([
    0xff, 0xd8,
    0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0,
    ...(little ? [0x49, 0x49, 0x2a, 0] : [0x4d, 0x4d, 0, 0x2a]), ...long(8),
    ...short(1), ...short(0x0112), ...short(3), ...long(1), ...short(orientation), 0, 0,
    0, 0, 0, 0,
    0xff, 0xda, 0, 12, 3, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3f, 0, 0, 0xff, 0xd9,
  ])
}

// Exif orientation n as DrawingML shows it: the flip comes first, then the clockwise turn
const TURNS: Record<number, { rotDeg: number; flipH: boolean; flipV: boolean }> = {
  2: { rotDeg: 0, flipH: true, flipV: false }, // mirrored
  3: { rotDeg: 180, flipH: false, flipV: false },
  4: { rotDeg: 0, flipH: false, flipV: true }, // mirrored top to bottom
  5: { rotDeg: 270, flipH: true, flipV: false }, // mirrored, then 270 clockwise
  6: { rotDeg: 90, flipH: false, flipV: false },
  7: { rotDeg: 90, flipH: true, flipV: false }, // mirrored, then 90 clockwise
  8: { rotDeg: 270, flipH: false, flipV: false },
}

it('jpegUpright turns each Exif orientation by its drawing and sets the bytes upright', () => {
  for (const little of [false, true]) {
    expect(jpegUpright(jpeg(1, little))).toBeNull()
    for (const [orientation, turn] of Object.entries(TURNS)) {
      const upright = jpegUpright(jpeg(Number(orientation), little))
      expect(upright, `orientation ${orientation}`).toMatchObject(turn)
      expect(jpegOrientation(upright!.bytes)).toBe(1)
      expect(upright!.bytes.length).toBe(jpeg(1, little).length)
    }
  }
})
