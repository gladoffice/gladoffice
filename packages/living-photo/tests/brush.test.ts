// SPDX-License-Identifier: Apache-2.0
// docs/spec/living-photo.md, 2 and 4.2: the masks the panel paints (the pure parts; pack
// and unpack need a canvas and are covered in the browser).
import { describe, expect, it } from 'vitest'
import { channelOf, emptyMasks, fill, maskSize, paint } from '../src/brush'
import { MASK_SIDE } from '../src/types'

const at = (m: ReturnType<typeof emptyMasks>, x: number, y: number) =>
  Array.from(m.data.subarray((y * m.w + x) * 4, (y * m.w + x) * 4 + 4))

describe('brush', () => {
  it('the masks keep the photo aspect with the long side at most MASK_SIDE', () => {
    expect(maskSize(4000, 3000)).toEqual({ w: MASK_SIDE, h: 768 })
    expect(maskSize(300, 200)).toEqual({ w: 300, h: 200 })
    const m = emptyMasks(300, 200)
    expect(at(m, 10, 10)).toEqual([0, 0, 0, 255])
  })

  it('a stroke paints the chosen channel', () => {
    const m = emptyMasks(200, 100)
    const box = paint(m, 'sky', 150, 50, 10, 0.5, [50, 50])
    expect(box).toEqual([40, 40, 161, 61])
    // along the segment, not only at its ends
    for (const x of [50, 75, 100, 125, 150]) expect(at(m, x, 50)).toEqual([0, 255, 0, 255])
    // the soft edge fades, and nothing beyond the radius
    const edge = at(m, 100, 58)[1]!
    expect(edge).toBeGreaterThan(0)
    expect(edge).toBeLessThan(255)
    expect(at(m, 100, 62)[1]).toBe(0)
    // the brush never lowers a channel
    paint(m, 'sky', 100, 50, 10, 1)
    expect(at(m, 100, 50)[1]).toBe(255)
    expect(channelOf(m, 'water').every((v) => v === 0)).toBe(true)
  })

  it('erase clears every channel', () => {
    const m = emptyMasks(100, 100)
    paint(m, 'water', 50, 50, 30, 0)
    paint(m, 'sky', 50, 50, 30, 0)
    paint(m, 'freeze', 50, 50, 30, 0)
    expect(at(m, 50, 50)).toEqual([255, 255, 255, 255])
    paint(m, 'erase', 50, 50, 10, 0)
    expect(at(m, 50, 50)).toEqual([0, 0, 0, 255])
    expect(at(m, 50, 70)).toEqual([255, 255, 255, 255])
  })

  it('near and far are hints of their own: they leave the masks, replace each other, and erase clears them', () => {
    const m = emptyMasks(100, 100)
    paint(m, 'water', 50, 50, 30, 0)
    paint(m, 'near', 50, 50, 20, 0)
    expect(at(m, 50, 50)).toEqual([255, 0, 0, 254])
    paint(m, 'far', 50, 50, 10, 0.5)
    expect(at(m, 50, 50)).toEqual([255, 0, 0, 253])
    expect(at(m, 65, 50)).toEqual([255, 0, 0, 254])
    paint(m, 'erase', 50, 50, 12, 0)
    expect(at(m, 50, 50)).toEqual([0, 0, 0, 255])
    const row = emptyMasks(3, 1)
    fill(row, 'near', [255, 0, 0], false)
    fill(row, 'far', [0, 200, 20], false)
    fill(row, 'near', [0, 0, 255], false)
    expect([3, 7, 11].map((i) => row.data[i])).toEqual([255, 253, 254])
  })

  it('a fill replaces the channel, or adds to it with shift', () => {
    const m = emptyMasks(4, 1)
    fill(m, 'water', [255, 0, 0, 0], false)
    fill(m, 'water', [0, 0, 128, 0], true)
    expect(Array.from(channelOf(m, 'water'))).toEqual([255, 0, 128, 0])
    fill(m, 'water', [0, 255, 0, 0], false)
    expect(Array.from(channelOf(m, 'water'))).toEqual([0, 255, 0, 0])
  })
})
