// SPDX-License-Identifier: Apache-2.0
// A film's bloom in the video export (docs/spec/motion/film-post.md, 11.8).
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { bloomPass } from './bloom'
import { filmJob } from './look'
import { FILM_DEFAULTS, type Bloom } from '../../video/film'
import type { Ctx2D } from './draw'

const BLOOM: Bloom = { threshold: 0.6, radius: 12, gain: 0.3, keys: [] }

/** a 2D context on a canvas `name` of `w` × `h` that records what is drawn and how */
function recorder(width: number, height: number, calls: string[], name: string) {
  const canvas = { width, height, name }
  const state = () =>
    `${ctx.globalCompositeOperation} a${ctx.globalAlpha} f(${ctx.filter}) ${ctx.imageSmoothingEnabled ? ctx.imageSmoothingQuality : 'nearest'}`
  const ctx = {
    canvas,
    globalCompositeOperation: 'source-over',
    globalAlpha: 1,
    filter: 'none',
    fillStyle: '',
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'low',
    save() {},
    restore() {},
    setTransform() {},
    drawImage(img: { name: string }, ...r: number[]) {
      calls.push(`${name} ← ${img.name} ${r.join(',')} ${state()}`)
    },
    fillRect(...r: number[]) {
      calls.push(`${name} fill ${ctx.fillStyle} ${r.join(',')} ${state()}`)
    },
  }
  return ctx as unknown as Ctx2D
}

/** a bloom pass over recorders; the calls it made and how many canvases */
function recorded() {
  const calls: string[] = []
  const names = ['half', 'small', 'bright', 'near', 'far', 'farBlur']
  let made = 0
  const pass = bloomPass((w, h) => {
    const ctx = recorder(w, h, calls, names[made++ % names.length]!)
    return { canvas: ctx.canvas as OffscreenCanvas, g: ctx }
  })
  return { pass, calls, made: () => made }
}

describe('film bloom in the export', () => {
  it('the export adds the bloom in one scaled lighter copy of a quarter-size glow', () => {
    const { pass, calls, made } = recorded()
    const frame = recorder(1920, 1080, calls, 'frame')
    pass(frame, BLOOM, 0)
    expect(calls).toEqual([
      // the frame halved twice: each pixel the average of 4 × 4
      'half ← frame 0,0,960,540 copy a1 f(none) low',
      'small ← half 0,0,480,270 copy a1 f(none) low',
      // the bright pass: max(0, c − 0.6) = c − min(c, 0.6)
      'bright ← small 0,0,480,270 copy a1 f(none) low',
      'bright fill rgb(153,153,153) 0,0,480,270 darken a1 f(none) low',
      'small ← bright 0,0 difference a1 f(none) low',
      // the near level lifted by 1 / (1 − 0.6), blurred σ 12 / 4, at the gain
      'near ← small 0,0,480,270 copy a0.3 f(brightness(2.5) blur(3px)) low',
      // the far level from it, a twelfth of the frame, blurred on to σ 26.4 output px
      'far ← near 0,0,160,90 copy a1 f(none) low',
      'farBlur ← far 0,0,160,90 copy a1 f(blur(1.9596px)) low',
      'near ← farBlur 0,0,480,270 lighter a1 f(none) low',
      // one copy over the frame, made full size
      'frame ← near 0,0,1920,1080 lighter a1 f(none) low',
    ])
    // the canvases are made once an export
    pass(frame, BLOOM, 40)
    expect(made()).toBe(6)
  })

  it('the bloom pass draws the same calls every time and follows its gain keys', () => {
    const run = (b: Bloom, ms: number) => {
      const { pass, calls } = recorded()
      pass(recorder(1280, 720, calls, 'frame'), b, ms)
      return createHash('sha256').update(calls.join('\n')).digest('hex').slice(0, 16)
    }
    expect(run(BLOOM, 0)).toBe(run(BLOOM, 0))
    expect(run(BLOOM, 0)).toMatchInlineSnapshot(`"1d4a2eebcbbe8819"`)
    const keyed = {
      ...BLOOM,
      keys: [
        { at: 0, value: 0 },
        { at: 100, value: 1.5 },
      ],
    }
    // a gain of 0 draws nothing; above 1 the glow is added again for the rest
    const { pass, calls } = recorded()
    const frame = recorder(1280, 720, calls, 'frame')
    pass(frame, keyed, 0)
    expect(calls).toEqual([])
    pass(frame, keyed, 500)
    expect(calls.filter((c) => c.startsWith('frame'))).toEqual([
      'frame ← near 0,0,1280,720 lighter a1 f(none) low',
      'frame ← near 0,0,1280,720 lighter a0.5 f(none) low',
    ])
  })

  it('a film with bloom carries it into the export job, in every format', () => {
    const film = { ...FILM_DEFAULTS, motionBlur: false, bloom: BLOOM }
    expect(filmJob(film, 30, { animatedImage: false, realtime: false })).toEqual({ bloom: BLOOM })
    expect(filmJob(film, 30, { animatedImage: true, realtime: true })).toEqual({ bloom: BLOOM })
    expect(
      filmJob({ ...FILM_DEFAULTS, motionBlur: false }, 30, {
        animatedImage: false,
        realtime: false,
      }),
    ).toBeUndefined()
  })
})
