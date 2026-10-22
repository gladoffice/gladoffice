// SPDX-License-Identifier: Apache-2.0
// Engine fixes the round-2 (C) flagships found (docs/spec/motion.md, 9.26): each test pins
// one bug.
import { describe, expect, it } from 'vitest'
import { createImage, createPage } from '../utils/factory'
import type { CanvasElement, ElementAnimation, Page } from '../types'
import { isEasingId } from './easing'
import { effectOf } from './effects/index'
import { samplePage } from './sample'
import { buildTimeline, compileEffect } from './timeline'

const SIZE = { width: 1920, height: 1080 }
const CTX = { ...SIZE, seed: 'fixes' }
const anim = (over: Partial<ElementAnimation>): ElementAnimation => ({
  effect: 'fade',
  duration: 1000,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})
const page = (elements: CanvasElement[], over: Partial<Page> = {}): Page => ({
  ...createPage(),
  elements,
  ...over,
})
/** a full-page picture: far, so the camera covers its frame */
const ground = (animations: ElementAnimation[]) => ({
  ...createImage({ id: 'p', x: 0, y: 0, width: 1920, height: 1080 }),
  animations,
})
const wipe = anim({ effect: 'wipe', params: { from: 'left' } })
const iris = anim({ effect: 'iris' })

describe('a clip entrance and a loop or the camera on the same picture', () => {
  it("an entrance's clip wins over a loop's until it ends, then the loop's takes over", () => {
    const loop = anim({ effect: 'ken-burns', trigger: 'loop', order: 1, duration: 8000 })
    const p = page([ground([wipe, loop])])
    const mid = samplePage(p, 500, CTX).get('p')!
    // half wiped in from the left: the right part still hidden
    expect(mid.inset![1]).toBeGreaterThan(1)
    const later = samplePage(p, 1000 + 2000, CTX).get('p')!
    // as with an entrance that does not clip
    const alone = samplePage(page([ground([anim({}), loop])]), 3000, CTX).get('p')!
    expect(later.inset).toEqual(alone.inset)
  })

  it("an entrance's clip wins over the camera's frame cover until it ends", () => {
    const camera = { move: 'drift' as const, direction: 'right' as const }
    const p = page([ground([iris])], { camera })
    const mid = samplePage(p, 500, CTX).get('p')!
    expect(mid.circle![0]).toBeGreaterThan(0)
    // one clip at a time: the iris's, not the camera's cover beside it
    expect(mid.inset).toBeUndefined()
    // the camera still moves the picture meanwhile
    expect(mid.x).toBeGreaterThan(0)
    const later = samplePage(p, 3000, CTX).get('p')!
    const alone = samplePage(page([ground([anim({})])], { camera }), 3000, CTX).get('p')!
    expect(later.inset).toEqual(alone.inset)
    expect(later.circle).toBeUndefined()
  })

  it("the camera's clip plays under the element's effects; its move still adds on top", () => {
    const t = buildTimeline(page([ground([wipe])], { camera: { move: 'drift' } }), CTX)
    const own = t.camera!.filter((s) => s.id === 'p')
    expect(own).toHaveLength(2)
    const clip = own.find((s) => s.under)!
    const move = own.find((s) => !s.under)!
    expect(clip.kf!.every((f) => f.inset && f.x === undefined && f.scale === undefined)).toBe(true)
    expect(move.kf!.every((f) => f.inset === undefined)).toBe(true)
    expect(move.add).toBe(true)
    // a picture without a clip of its own keeps one camera step
    const plain = buildTimeline(page([ground([])], { camera: { move: 'drift' } }), CTX)
    expect(plain.camera!.filter((s) => s.id === 'p')).toHaveLength(1)
  })

  it('loops play under the other effects of their element', () => {
    const loop = anim({ effect: 'ken-burns', trigger: 'loop', order: 1, duration: 8000 })
    const t = buildTimeline(page([ground([wipe, loop])]), CTX)
    expect(t.loops![0]!.under).toBe(true)
    expect(t.auto[0]!.under).toBeUndefined()
  })
})

describe('smaller fixes', () => {
  const picture = createImage({ id: 'q', width: 400, height: 300 })

  it('scale-in turns from its rotate parameter', () => {
    const s = compileEffect(
      { effect: 'scale-in', duration: 1010, params: { rotate: 10 } },
      picture,
      CTX,
    )
    expect(s.kf![0]!.rotate).toBe(10)
    expect(s.kf!.at(-1)!.rotate).toBe(0)
    const plain = compileEffect({ effect: 'scale-in', duration: 1010 }, picture, CTX)
    expect(plain.kf!.every((f) => !f.rotate)).toBe(true)
  })

  it('steps(n) and flicker are easings an element may name', () => {
    for (const id of ['steps(4)', 'steps(12)', 'flicker', 'on-twos', 'settle'])
      expect(isEasingId(id), id).toBe(true)
    for (const id of ['steps(0)', 'steps(4, start)', 'steps()', 'flickers', 'flicker(2)'])
      expect(isEasingId(id), id).toBe(false)
    const stepped = compileEffect(
      { effect: 'wipe', duration: 1000, easing: 'steps(4)' },
      picture,
      CTX,
    )
    expect(stepped.ease).toBe('steps(4)')
  })

  it('flicker dips the effect a few times, never more than 3 a second', () => {
    const dips = (duration: number) => {
      const s = compileEffect({ effect: 'fade', duration, easing: 'flicker' }, picture, CTX)
      const o = s.kf!.map((f) => f.opacity ?? 1)
      let n = 0
      for (let i = 1; i < o.length; i++) if (o[i]! < o[i - 1]! - 0.1) n++
      return n
    }
    expect(dips(1000)).toBeGreaterThanOrEqual(2)
    expect(dips(1000)).toBeLessThanOrEqual(3)
    expect(dips(3000)).toBeLessThanOrEqual(9)
    expect(dips(200)).toBe(0)
  })

  it('halftone develop is linear by default, so its dots read', () => {
    const s = compileEffect({ effect: 'halftone-develop', duration: 1400 }, picture, CTX)
    const ps = s.mask!.ps
    ps.forEach((v, k) => expect(v).toBeCloseTo(k / (ps.length - 1), 3))
  })

  it('pendulum can fade in as it starts to swing', () => {
    const swing = (params: Record<string, boolean>) =>
      compileEffect({ effect: 'pendulum', duration: 4000, params }, picture, CTX).kf!
    expect(swing({}).every((f) => f.opacity === undefined)).toBe(true)
    const faded = swing({ fade: true })
    expect(faded[0]!.opacity).toBe(0)
    expect(faded.at(-1)!.opacity).toBe(1)
  })

  it('ink bleed spreads over its run, not all at its start', () => {
    const s = compileEffect({ effect: 'ink-bleed', duration: 1600 }, picture, CTX)
    const ps = s.mask!.ps
    const at = (p: number) => ps[Math.round(p * (ps.length - 1))]!
    expect(at(0.2)).toBeLessThan(0.5)
    expect(at(0.5)).toBeGreaterThan(0.5)
  })

  it('the default tape shows on a cream page', () => {
    const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
    const cream = hex('#f4ecd8')
    const tape = hex(String(effectOf('tape').params!.color))
    // the tape at 60 % over the page, against the page: at least 20 levels darker
    const over = tape.map((v, i) => 0.6 * v + 0.4 * cream[i]!)
    const drop = cream.reduce((n, v, i) => n + v - over[i]!, 0) / 3
    expect(drop).toBeGreaterThan(20)
  })

  it('spotlight opens gently by default', () => {
    expect(effectOf('spotlight').easing).toBe('glide')
    const s = compileEffect({ effect: 'spotlight', duration: 1400 }, picture, CTX)
    const radius = (t: number) => {
      const f = s.kf!.reduce((a, b) => (Math.abs(b.o - t) < Math.abs(a.o - t) ? b : a))
      return f.spot![0]
    }
    // a quarter of the way in, well under half open
    expect(radius(0.25) / radius(1)).toBeLessThan(0.4)
  })

  it('ink roll inks at an even pace by default', () => {
    const s = compileEffect({ effect: 'ink-roll', duration: 1800 }, picture, CTX)
    const ps = s.mask!.ps
    ps.forEach((v, k) => expect(v).toBeCloseTo(k / (ps.length - 1), 3))
  })

  it('stamp can shake the page as it lands', () => {
    const stamp = (params?: Record<string, boolean>) =>
      compileEffect({ effect: 'stamp', duration: 360, ...(params ? { params } : {}) }, picture, CTX)
        .kf!
    expect(stamp().every((f) => !f.shake)).toBe(true)
    const kf = stamp({ shake: true })
    expect(kf.every((f) => f.shake)).toBe(true)
    expect(Math.max(...kf.map((f) => Math.abs(f.shake![1])))).toBeGreaterThan(2)
    expect(kf.at(-1)!.shake).toEqual([0, 0])
  })
})
