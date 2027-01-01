// SPDX-License-Identifier: Apache-2.0
// The brush's coordinates (docs/spec/living-photo.md, 4.4): a pointer on a rotated, zoomed,
// cropped and flipped picture lands on the right pixel of the uncropped photo.
import { describe, expect, it } from 'vitest'
import { createImage } from '../../../utils/factory'
import { arrowToPhoto, boxToPhoto, clientToBox, photoToBox, spokenAt } from './coords'

const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 6))

describe('Living Photo brush coordinates', () => {
  it('a pointer maps to photo coordinates through rotation, crop and flips', () => {
    // a 400 × 300 box on a 2:1 photo, cover-fit: the photo is 600 × 300, centred
    const el = createImage({ width: 400, height: 300, naturalAspect: 2 })
    // the box centre at (500, 400) on screen, zoom 2, turned 90° clockwise: its top faces
    // right, so two screen px right of the centre are one px up the box
    close(clientToBox(502, 400, { x: 500, y: 400 }, 90, 2, 400, 300), [200, 149])
    close(clientToBox(500, 400, { x: 500, y: 400 }, 90, 2, 400, 300), [200, 150])
    // unrotated, the box's left edge is a sixth into the photo
    close(boxToPhoto(el, 0, 0), [1 / 6, 0])
    close(boxToPhoto(el, 400, 300), [5 / 6, 1])
    // the crop moved to the left end of the photo
    close(boxToPhoto({ ...el, cropX: 0 }, 0, 150), [0, 0.5])
    // mirrored: the same part of the photo, its left end now at the box's right edge
    close(boxToPhoto({ ...el, cropX: 0, flipH: true }, 400, 150), [0, 0.5])
    close(boxToPhoto({ ...el, flipV: true }, 200, 0), [0.5, 1])
  })

  it('an arrow key moves a handle that way on the screen, and its place is said as it is seen', () => {
    const el = createImage({ width: 400, height: 300, naturalAspect: 4 / 3 })
    const middle: [number, number] = [200, 150]
    close(arrowToPhoto(el, middle, 'ArrowRight', 0.1, 0)!, [0.6, 0.5])
    // turned 90° clockwise, the picture's top faces right
    close(arrowToPhoto(el, middle, 'ArrowRight', 0.1, 90)!, [0.5, 0.4])
    expect(arrowToPhoto(el, middle, 'ArrowDown', 0.1, 90, true)).toBeNull()
    expect(arrowToPhoto(el, middle, 'ArrowRight', 0.1, 0, true)).toBeNull()
    expect(arrowToPhoto(el, middle, 'Enter', 0.1, 0)).toBeNull()
    // mirrored: to the right is to the left on the photo, and still heard as to the right
    const flipped = { ...el, flipH: true }
    const moved = arrowToPhoto(flipped, middle, 'ArrowRight', 0.1, 0)!
    close(moved, [0.4, 0.5])
    expect(spokenAt(flipped, photoToBox(flipped, ...moved))).toEqual([60, 50])
  })

  it('photo coordinates map back to the box', () => {
    const el = createImage({
      width: 400,
      height: 300,
      naturalAspect: 2,
      cropX: 0.2,
      cropScale: 1.5,
      flipH: true,
    })
    for (const [x, y] of [
      [0, 0],
      [123, 45],
      [400, 300],
    ]) {
      const [u, v] = boxToPhoto(el, x!, y!)
      close(photoToBox(el, u, v), [x!, y!])
    }
  })
})
