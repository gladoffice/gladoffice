// SPDX-License-Identifier: Apache-2.0
// One grade and grain for the whole film (docs/spec/motion/film-post.md, 11.3).
import { describe, expect, it } from 'vitest'
import { FILM_DEFAULTS, filmCss, grainOffset, grainPixels, type Film } from '../../video/film'
import { drawLook, filmJob, gradedCanvas } from './look'
import type { Ctx2D, Scratch } from './draw'

/** a 2D context that records what is drawn and with which state */
function recorder(width = 1920, height = 1080) {
  const calls: string[] = []
  const state = { filter: 'none', globalAlpha: 1, globalCompositeOperation: 'source-over' }
  const ctx = {
    canvas: { width, height },
    ...state,
    save() {},
    restore() {},
    setTransform(...m: number[]) {
      calls.push(`transform ${m.join(',')}`)
    },
    fillRect(...r: number[]) {
      calls.push(`fill ${this.globalCompositeOperation} ${this.globalAlpha} ${r.join(',')}`)
    },
    drawImage() {
      calls.push(`image ${this.globalCompositeOperation} ${this.filter}`)
    },
    createRadialGradient: () => ({ addColorStop: () => undefined }),
    createPattern: () => ({}),
  }
  return { ctx: ctx as unknown as Ctx2D, calls }
}

const scratchOf =
  (ctx: Ctx2D): Scratch =>
  () => ({ canvas: {} as CanvasImageSource, ctx })
const film = (over: Partial<Film>): Film => ({ ...FILM_DEFAULTS, ...over })

describe('the film look', () => {
  it('no look draws nothing on the frame', () => {
    const { ctx, calls } = recorder()
    drawLook(ctx, FILM_DEFAULTS, 3, {} as CanvasImageSource)
    expect(gradedCanvas(FILM_DEFAULTS, scratchOf(ctx))).toBeNull()
    expect(calls.filter((c) => !c.startsWith('transform'))).toEqual([])
    expect(filmCss(FILM_DEFAULTS, 3, 1920, 1080, 'tile.png')).toEqual({ filter: '', layers: [] })
  })

  it('the grade multiplies brightness, contrast and saturation in one filter', () => {
    const f = film({ brightness: 1.1, contrast: 0.9, saturation: 0.8 })
    const { ctx, calls } = recorder()
    // the frame drawn aside comes onto the frame through the grade: one copy
    const aside = gradedCanvas(f, scratchOf(ctx))!
    drawLook(ctx, f, 0, null, aside.canvas)
    expect(calls.filter((c) => c.startsWith('image'))).toEqual([
      'image copy brightness(1.1) contrast(0.9) saturate(0.8)',
    ])
    expect(filmCss(f, 0, 1920, 1080).filter).toBe('brightness(1.1) contrast(0.9) saturate(0.8)')
    // a warm wash and a vignette: one fill each
    const { ctx: c2, calls: more } = recorder()
    drawLook(c2, film({ temperature: 0.4, vignette: 0.5 }), 0, null)
    expect(more.filter((c) => c.startsWith('fill'))).toEqual([
      'fill soft-light 0.2 0,0,1920,1080',
      'fill source-over 1 -1,-1,2,2',
    ])
  })

  it('the grain is the same for the same frame and changes from frame to frame', () => {
    expect(grainPixels()).toEqual(grainPixels())
    const px = grainPixels()
    const greys = Array.from({ length: 1000 }, (_, i) => px[i * 4]!)
    const mean = greys.reduce((a, b) => a + b, 0) / greys.length
    expect(Math.abs(mean - 128)).toBeLessThan(6)
    expect(new Set(greys).size).toBeGreaterThan(50)
    expect(grainOffset(7)).toEqual(grainOffset(7))
    const offsets = new Set(Array.from({ length: 24 }, (_, n) => grainOffset(n).join()))
    expect(offsets.size).toBe(24)
    const f = film({ grain: 0.3 })
    const { ctx, calls } = recorder()
    drawLook(ctx, f, 5, {} as CanvasImageSource)
    const [ox, oy] = grainOffset(5)
    // 1080 lines: a 2 px cell (round(1080 / 720))
    expect(calls).toContain(`transform 2,0,0,2,${-ox * 2},${-oy * 2}`)
    expect(calls).toContain(`fill overlay 0.3 ${ox},${oy},960,540`)
    // the preview's CSS: the same tile, cell and offset
    const css = filmCss(f, 5, 1920, 1080, 'tile.png').layers[0]!
    expect(css).toContain(`background-position:${-ox * 2}px ${-oy * 2}px`)
    expect(css).toContain('mix-blend-mode:overlay')
  })
})

describe('what an export draws', () => {
  it('blurs MP4 and WebM only, and keeps the grain out of animated images', () => {
    const mp4 = { animatedImage: false, realtime: false }
    expect(filmJob(FILM_DEFAULTS, 30, mp4)).toEqual({ blur: { open: 1000 / 60, samples: 8 } })
    expect(filmJob(film({ shutter: 90, samples: 4 }), 60, mp4)!.blur).toEqual({
      open: 1000 / 60 / 4,
      samples: 4,
    })
    expect(filmJob(film({ motionBlur: false }), 30, mp4)).toBeUndefined()
    expect(filmJob(FILM_DEFAULTS, 30, { ...mp4, realtime: true })).toBeUndefined()
    const look = film({ grain: 0.3, contrast: 1.1 })
    expect(filmJob(look, 15, { animatedImage: true, realtime: false })).toEqual({
      look,
      grain: false,
    })
    expect(filmJob(look, 30, mp4)).toMatchObject({ look, grain: true })
  })
})
