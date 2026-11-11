// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from 'vitest'
import { GIF_MAX_FPS, GIF_MAX_WIDTH, gifSize, gifTimes, writeGif } from '../src/gif'

/** the frames of a GIF: each image's delay in centiseconds (walks the blocks) */
function gifFrames(bytes: Uint8Array): number[] {
  expect(String.fromCharCode(...bytes.subarray(0, 6))).toBe('GIF89a')
  let p = 13
  const flags = bytes[10]!
  if (flags & 0x80) p += 3 * (1 << ((flags & 7) + 1))
  const delays: number[] = []
  let delay = 0
  const skipSubBlocks = () => {
    while (bytes[p]) p += bytes[p]! + 1
    p++
  }
  for (;;) {
    const block = bytes[p++]
    if (block === 0x3b) return delays
    if (block === 0x21) {
      const label = bytes[p++]
      if (label === 0xf9) delay = bytes[p + 2]! | (bytes[p + 3]! << 8)
      skipSubBlocks()
    } else if (block === 0x2c) {
      const local = bytes[p + 8]!
      p += 9
      if (local & 0x80) p += 3 * (1 << ((local & 7) + 1))
      p++ // LZW minimum code size
      skipSubBlocks()
      delays.push(delay)
    } else throw new Error(`bad block ${block}`)
  }
}

describe('GIF', () => {
  test('a GIF of a cut has the frames of that range', async () => {
    const cut = { start: 2, end: 3.2 }
    const times = gifTimes(cut, GIF_MAX_FPS)
    expect(times).toHaveLength(18) // 1.2 s at 15 fps
    expect(times[0]).toBe(2)
    for (const t of times) {
      expect(t).toBeGreaterThanOrEqual(cut.start)
      expect(t).toBeLessThan(cut.end)
    }
    const grabbed: number[] = []
    const size = { width: 4, height: 2 }
    const bytes = await writeGif(cut, size, async (t) => {
      grabbed.push(t)
      // each moment its own grey, so no frame merges with the one before
      const v = Math.round((t - cut.start) * 100)
      return new Uint8ClampedArray(size.width * size.height * 4).map((_, i) =>
        i % 4 === 3 ? 255 : v,
      )
    })
    expect(grabbed).toEqual(times)
    const delays = gifFrames(bytes)
    expect(delays).toHaveLength(times.length)
    // the frames last the range: 1.2 s
    expect(delays.reduce((a, b) => a + b, 0)).toBe(120)
  })

  test('identical frames merge into one longer frame', async () => {
    const still = new Uint8ClampedArray(2 * 2 * 4).fill(200)
    const bytes = await writeGif({ start: 0, end: 1 }, { width: 2, height: 2 }, async () => still)
    expect(gifFrames(bytes)).toEqual([100])
  })

  test('a GIF is at most 480 px wide and 15 frames a second', () => {
    expect(gifSize(1920, 1080)).toEqual({ width: GIF_MAX_WIDTH, height: 270 })
    expect(gifSize(320, 240)).toEqual({ width: 320, height: 240 })
    expect(gifTimes({ start: 0, end: 1 }, 60)).toHaveLength(15)
    // a part shorter than a frame still has one
    expect(gifTimes({ start: 5, end: 5.01 }, 15)).toEqual([5])
  })
})
