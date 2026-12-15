// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from 'vitest'
import { gifTimes, writeGif } from '../src/gif'
import {
  GIF_MAX_FPS,
  GIF_MAX_WIDTH,
  GIF_RATES,
  GIF_START,
  GIF_WIDTHS,
  gifSettings,
  gifSize,
} from '../src/gif-settings'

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
    const times = gifTimes(cut, GIF_START.fps)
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

  test('GIF options clamp to the limits and fall back to the start values', () => {
    expect(GIF_START).toEqual({ width: 480, fps: 15 })
    expect(GIF_WIDTHS).toEqual([240, 360, 480, 720])
    expect(GIF_RATES).toEqual([10, 12, 15, 24])
    expect(gifSettings()).toEqual(GIF_START)
    expect(gifSettings({ width: 360, fps: 24 })).toEqual({ width: 360, fps: 24 })
    expect(gifSettings({ width: 4000, fps: 60 })).toEqual({
      width: GIF_MAX_WIDTH,
      fps: GIF_MAX_FPS,
    })
    expect(gifSettings({ width: 2, fps: 0 })).toEqual({ width: 16, fps: 1 })
    expect(gifSettings({ width: 300.4, fps: 12.6 })).toEqual({ width: 300, fps: 13 })
    expect(gifSettings({ width: Number.NaN, fps: '24' })).toEqual(GIF_START)
    // a rate over the limit is taken at the limit
    expect(gifTimes({ start: 0, end: 1 }, 60)).toHaveLength(GIF_MAX_FPS)
  })

  test('a GIF is never scaled up', () => {
    expect(gifSize(1920, 1080)).toEqual({ width: 480, height: 270 })
    expect(gifSize(1920, 1080, 720)).toEqual({ width: 720, height: 405 })
    expect(gifSize(1920, 1080, 240)).toEqual({ width: 240, height: 135 })
    expect(gifSize(320, 240)).toEqual({ width: 320, height: 240 })
    expect(gifSize(160, 120, 720)).toEqual({ width: 160, height: 120 })
  })

  test('a GIF has duration × fps frames within the cut', async () => {
    for (const fps of GIF_RATES) {
      const cut = { start: 1.5, end: 3.5 }
      const times = gifTimes(cut, fps)
      expect(times).toHaveLength(2 * fps)
      expect(times[0]).toBe(cut.start)
      expect(times.at(-1)!).toBeLessThan(cut.end)
      expect(times[1]! - times[0]!).toBeCloseTo(1 / fps, 9)
    }
    // a part shorter than a frame still has one
    expect(gifTimes({ start: 5, end: 5.01 }, 15)).toEqual([5])
    // the written frames last the cut at the rate asked
    const cut = { start: 0, end: 1 }
    let n = 0
    const bytes = await writeGif(
      cut,
      { width: 2, height: 2 },
      // each frame its own grey, so none merges
      async () => new Uint8ClampedArray(16).fill(n++ * 10).map((v, i) => (i % 4 === 3 ? 255 : v)),
      { fps: 24 },
    )
    const delays = gifFrames(bytes)
    expect(delays).toHaveLength(24)
    expect(delays.reduce((a, b) => a + b, 0)).toBe(100)
    // the last frame ends with the cut, not a whole frame later
    const sum = (d: number[]) => d.reduce((a, b) => a + b, 0)
    const slow = await writeGif(
      { start: 0, end: 1.2 },
      { width: 2, height: 2 },
      async () => new Uint8ClampedArray(16).fill(n++ * 10).map((v, i) => (i % 4 === 3 ? 255 : v)),
      { fps: 1 },
    )
    expect(gifFrames(slow)).toEqual([100, 20])
    // a still longer than a GIF delay holds (65,535 cs) is the same frame again
    const still = new Uint8ClampedArray(16).fill(90)
    const long = await writeGif(
      { start: 0, end: 700 },
      { width: 2, height: 2 },
      async () => still,
      {
        fps: 1,
      },
    )
    expect(gifFrames(long)).toEqual([65_535, 4_465])
    expect(sum(gifFrames(long))).toBe(70_000)
  })
})
