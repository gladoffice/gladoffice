// SPDX-License-Identifier: MIT
import { describe, expect, it } from 'vitest'
import {
  CLIP_MS,
  blendLoop,
  clipArgs,
  clipStart,
  frameDiff,
  frameStats,
  pickMoment,
  scaleFor,
} from './motion-previews-core.mjs'

/** a w × h frame of one colour with `boxes` [x, y, w, h, value] drawn on it */
function frame(w, h, ground = 240, boxes = []) {
  const data = new Uint8Array(w * h * 4).fill(ground)
  for (const [bx, by, bw, bh, v] of boxes)
    for (let y = by; y < by + bh; y++)
      for (let x = bx; x < bx + bw; x++) {
        const i = (y * w + x) * 4
        data[i] = data[i + 1] = data[i + 2] = v
      }
  return { width: w, height: h, data }
}

describe('motion previews', () => {
  it('an empty frame scores no detail and no coverage, a busy one both', () => {
    expect(frameStats(frame(20, 20))).toEqual({ detail: 0, coverage: 0 })
    const busy = frameStats(frame(20, 20, 240, [[2, 2, 8, 8, 20], [12, 4, 6, 12, 90]]))
    expect(busy.detail).toBeGreaterThan(0)
    expect(busy.coverage).toBeGreaterThan(0.2)
  })

  it('frames that differ show it, equal frames do not', () => {
    expect(frameDiff(frame(8, 8), frame(8, 8))).toBe(0)
    expect(frameDiff(frame(8, 8, 0), frame(8, 8, 255))).toBe(255)
  })

  it('the automatic poster is a full, settled frame, never the opening or the end', () => {
    // 0–12 s every 0.5 s: empty, then full from 4 s, with a transition at 8 s
    const times = Array.from({ length: 25 }, (_, i) => i * 500)
    const stats = times.map((t) =>
      t < 4000 ? { detail: 1, coverage: 0.05 } : { detail: 10, coverage: 0.6 },
    )
    const diffs = times.map((t) => (t === 7500 || t === 8000 ? 60 : t === 3500 ? 40 : 1))
    const { t, candidates } = pickMoment(stats, diffs, times, 12_000)
    expect(t).toBeGreaterThanOrEqual(4000)
    expect(t).toBeLessThanOrEqual(12_000 - CLIP_MS)
    expect([7500, 8000]).not.toContain(t)
    expect(candidates[0].t).toBe(t)
    for (const a of candidates)
      for (const b of candidates) if (a !== b) expect(Math.abs(a.t - b.t)).toBeGreaterThanOrEqual(1500)
  })

  it('the clip starts at the poster, earlier only when the film ends first', () => {
    expect(clipStart(4000, 20_000)).toBe(4000)
    expect(clipStart(19_000, 20_000)).toBe(17_000)
    expect(clipStart(1000, 2000)).toBe(0)
  })

  it('the clip ends fading into its first frame, so the loop does not jump', () => {
    const frames = Array.from({ length: 10 }, (_, i) => new Uint8Array(4).fill(i === 0 ? 0 : 200))
    blendLoop(frames)
    expect([...frames[4]]).toEqual([200, 200, 200, 200])
    expect(frames[9][0]).toBeLessThan(frames[5][0])
    expect(frames[9][0]).toBeGreaterThan(0)
  })

  it('a clip is muted H.264 yuv420p with faststart, at the template’s aspect', () => {
    const args = clipArgs('f/%03d.png', 'a.mp4')
    expect(args).toContain('-an')
    expect(args.join(' ')).toMatch(/libx264.*yuv420p.*\+faststart/)
    expect(scaleFor(1080, 1920, 360) * 1080).toBeCloseTo(202.5)
    expect(scaleFor(1920, 1080, 360) * 1920).toBe(360)
  })
})
