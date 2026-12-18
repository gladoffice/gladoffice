// SPDX-License-Identifier: Apache-2.0
// Custom motion extras (docs/spec/motion/custom-motion-extras.md, 12): pivot, seeded noise,
// additive steps, path orient, rx/ry/sx/sy keyframes.
import { describe, expect, it } from 'vitest'
import type { CanvasElement, ElementAnimation, Page } from '../../types'
import { createImage, createPage } from '../../utils/factory'
import type { MotionFrame } from '../frame'
import { ANIMATION_NOTES } from '../../agent/slide-ops'
import { VIDEO_MOTION_GUIDE } from '../../agent/video-motion-guide'
import { lossOf } from '../../export/hyperframes/motion'
import { frameCss } from '../keyframes'
import { samplePage } from '../sample'
import { keyframesParam, type Keyframe } from './keyframes'
import { path } from './path'
import { routeDraw } from './route-draw'

const CTX = { width: 1920, height: 1080, seed: 'kfx' }
const BOX = { x: 100, y: 100, width: 400, height: 300 }
const anim = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'keyframes',
  duration: 1000,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})
const kf = (list: Keyframe[]) => keyframesParam(list)

function sampler(animations: ElementAnimation[], el: Partial<CanvasElement> = {}, seed = 'kfx') {
  const element = {
    ...createImage(BOX),
    id: 'el',
    animations,
    ...el,
  } as CanvasElement
  const p: Page = { ...createPage(), elements: [element] }
  return (t: number) => samplePage(p, t, { ...CTX, seed }).get('el')!
}

const rad = (deg: number) => (deg * Math.PI) / 180
const turn = ([x, y]: [number, number], deg: number): [number, number] => [
  x * Math.cos(rad(deg)) - y * Math.sin(rad(deg)),
  x * Math.sin(rad(deg)) + y * Math.cos(rad(deg)),
]

/** where a point `d` (from the box's centre, in the element's own axes) is drawn under `f` */
function placed(f: MotionFrame, d: [number, number], own = 0): [number, number] {
  const k = f.scale ?? 1
  const [a, b] = turn(d, own)
  const [x, y] = turn([a * k * (f.sx ?? 1), b * k * (f.sy ?? 1)], f.rotate ?? 0)
  return [x + (f.x ?? 0), y + (f.y ?? 0)]
}

describe('pivot (12.2)', () => {
  it('a pivot keeps its point still while the step turns', () => {
    const at = sampler([
      anim({
        params: {
          kf: kf([
            { offset: 0, rotate: -30 },
            { offset: 1, rotate: 60 },
          ]),
          origin: '0 100',
        },
      }),
    ])
    // the bottom-left corner, from the centre
    const d: [number, number] = [-200, 150]
    for (const t of [0, 250, 500, 1000, 1500]) {
      const f = at(t)
      expect(f.rotate).toBeDefined()
      const [x, y] = placed(f, d)
      expect(x).toBeCloseTo(d[0], 1)
      expect(y).toBeCloseTo(d[1], 1)
    }
    // the centre itself moves
    expect(Math.hypot(at(500).x ?? 0, at(500).y ?? 0)).toBeGreaterThan(10)
  })

  it("a pivot keeps its point still under scale and the element's own rotation", () => {
    const at = sampler(
      [
        anim({
          params: {
            kf: kf([
              { offset: 0, scale: 0.5, rotate: 10, sx: 1.2 },
              { offset: 1, scale: 1.4, rotate: -20, sy: 0.8 },
            ]),
            origin: '100 0',
          },
        }),
      ],
      { rotation: 30 },
    )
    const d: [number, number] = [200, -150]
    const rest = turn(d, 30)
    for (const t of [0, 300, 700, 1000]) {
      const [x, y] = placed(at(t), d, 30)
      expect(x).toBeCloseTo(rest[0], 1)
      expect(y).toBeCloseTo(rest[1], 1)
    }
  })

  it('the keyframes own x and y move the pivot with the element', () => {
    const at = sampler([
      anim({
        params: {
          kf: kf([
            { offset: 0, x: 0, rotate: 0 },
            { offset: 1, x: 100, rotate: 90 },
          ]),
          origin: '50 0',
        },
      }),
    ])
    const [x, y] = placed(at(1000), [0, -150])
    expect(x).toBeCloseTo(100, 1)
    expect(y).toBeCloseTo(-150, 1)
  })
})

describe('noise and additive steps (12.3)', () => {
  const handheld = (params: Record<string, number | boolean | string> = {}) =>
    anim({
      duration: 4000,
      params: { kf: kf([{ offset: 0 }]), noise: 10, noiseTurn: 2, noiseHz: 1, ...params },
    })

  it('noise is seeded, smooth and starts and ends on the keyframes', () => {
    const at = sampler([handheld()])
    const xs = Array.from({ length: 241 }, (_, i) => at(i * (4000 / 240)))
    expect(xs[0]!.x ?? 0).toBeCloseTo(0, 6)
    expect(xs.at(-1)!.x ?? 0).toBeCloseTo(0, 6)
    expect(xs.at(-1)!.rotate ?? 0).toBeCloseTo(0, 6)
    // it moves, within its amplitudes
    expect(Math.max(...xs.map((f) => Math.abs(f.x ?? 0)))).toBeGreaterThan(2)
    expect(Math.max(...xs.map((f) => Math.abs(f.y ?? 0)))).toBeGreaterThan(2)
    expect(Math.max(...xs.map((f) => Math.abs(f.rotate ?? 0)))).toBeGreaterThan(0.3)
    for (const f of xs) {
      expect(Math.abs(f.x ?? 0)).toBeLessThanOrEqual(10)
      expect(Math.abs(f.y ?? 0)).toBeLessThanOrEqual(10)
      expect(Math.abs(f.rotate ?? 0)).toBeLessThanOrEqual(2)
    }
    // smooth: no jump between frames at 60 fps
    for (let i = 1; i < xs.length; i++)
      expect(Math.abs((xs[i]!.x ?? 0) - (xs[i - 1]!.x ?? 0))).toBeLessThan(2)
    // the same on every run; another element seed is another pattern, a written seed is fixed
    expect(sampler([handheld()])(1234)).toEqual(at(1234))
    expect(sampler([handheld()], {}, 'other')(1234).x).not.toBeCloseTo(at(1234).x ?? 0, 3)
    expect(sampler([handheld({ seed: 7 })], {}, 'other')(1234)).toEqual(
      sampler([handheld({ seed: 7 })])(1234),
    )
  })

  it("an additive step adds to the element's other steps whatever their order", () => {
    const move = anim({
      order: 1,
      duration: 1000,
      params: {
        kf: kf([
          { offset: 0, x: 0, rotate: 0, scale: 1 },
          { offset: 1, x: 200, rotate: 10, scale: 2 },
        ]),
      },
    })
    const extra = anim({
      order: 0,
      duration: 1000,
      params: {
        kf: kf([
          { offset: 0, x: 5, y: 3, rotate: 1, scale: 1.1 },
          { offset: 1, x: 5, y: 3, rotate: 1, scale: 1.1 },
        ]),
        add: true,
      },
    })
    // listed before or after the move, it adds on top of it
    for (const list of [
      [extra, move],
      [
        { ...move, order: 0 },
        { ...extra, order: 1 },
      ],
    ]) {
      const f = sampler(list)(500)
      expect(f.x).toBeCloseTo(105, 3)
      expect(f.y).toBeCloseTo(3, 3)
      expect(f.rotate).toBeCloseTo(6, 3)
      expect(f.scale).toBeCloseTo(1.65, 3)
    }
    // without add it replaces
    const { add: _, ...plain } = extra.params!
    expect(sampler([move, { ...extra, order: 2, params: plain }])(500).x).toBeCloseTo(5, 3)
  })

  it('an additive step drops what it cannot add', () => {
    const f = sampler([
      anim({
        params: {
          kf: kf([
            { offset: 0, x: 4, opacity: 0.5, blur: 3, rx: 20 },
            { offset: 1, x: 4 },
          ]),
          add: true,
        },
      }),
    ])(500)
    expect(f.x).toBeCloseTo(4, 3)
    expect(f.opacity).toBeUndefined()
    expect(f.blur).toBeUndefined()
    expect(f.rx).toBeUndefined()
  })
})

describe('path orient (12.4)', () => {
  it('a path with orient turns along its tangent', () => {
    const path = (params: Record<string, number | boolean | string>) =>
      sampler([
        {
          ...anim({ effect: 'path', duration: 1000, params }),
          path: 'M0 0 L100 0 L100 100',
        },
      ])
    // along the first leg: heading right; along the second: down
    const at = path({ orient: true })
    expect(at(100).rotate).toBeCloseTo(0, 3)
    expect(at(900).rotate).toBeCloseTo(90, 3)
    // a drawing that faces up turns 90° less; it holds its turn at the end
    const up = path({ orient: true, facing: -90 })
    expect(up(100).rotate).toBeCloseTo(90, 3)
    expect(up(3000).rotate).toBeCloseTo(180, 3)
    // without orient it does not turn
    expect(path({})(500).rotate).toBeUndefined()
    // headings unwrap: a turn past 180° goes on instead of spinning back
    const loop = sampler([
      {
        ...anim({ effect: 'path', duration: 1000, params: { orient: true } }),
        path: 'M0 0 L100 0 L100 100 L0 100 L0 0 L100 0',
      },
    ])
    expect(loop(990).rotate).toBeCloseTo(360, 0)
  })
})

describe('a motion path of several pieces (design-slide-tools.md, Motion paths)', () => {
  it('a path of two pieces jumps between them with no frame between', () => {
    const d = 'M0 0 L100 0 M500 0 L600 0'
    // the keyframes Web Animations plays: the first piece's end and the second's start at one offset
    const frames = path.keyframes!({ path: d, params: { orient: true } } as never)
    const k = frames.findIndex((f, i) => f.x === 100 && frames[i + 1]?.x === 500)
    expect(k).toBeGreaterThan(0)
    expect(frames[k + 1]!.o).toBe(frames[k]!.o)
    expect(frames[k]!.o).toBeCloseTo(0.5, 6)
    // sampled finer than any output: never between the pieces, always heading along them
    const at = sampler([
      { ...anim({ effect: 'path', duration: 1000, params: { orient: true } }), path: d },
    ])
    let before = 0
    let after = 0
    for (let t = 0; t <= 1000; t += 0.25) {
      const f = at(t)
      if (f.x! <= 100) before++
      else if (f.x! >= 500) after++
      else expect.unreachable(`x ${f.x} at ${t} ms`)
      expect(f.rotate).toBeCloseTo(0, 6)
    }
    expect(before).toBeGreaterThan(100)
    expect(after).toBeGreaterThan(100)
    // Route draw's follower dot rides the same frames
    const dot = routeDraw.parts!({ type: 'shape', route: d, params: {} } as never).follower!
    const j = dot.findIndex((f, i) => f.x === 100 && dot[i + 1]?.x === 500)
    expect(dot[j + 1]!.o).toBe(dot[j]!.o)
  })

  it('a path of two pieces eased as CSS cannot still jumps between them', () => {
    const d = 'M0 0 L100 0 M500 0 L600 0'
    for (const easing of ['spring-bouncy', 'elastic(3)'] as const) {
      const at = sampler([{ ...anim({ effect: 'path', duration: 1000, easing }), path: d }])
      for (let t = 0; t <= 1000; t++) {
        const x = at(t).x!
        if (x > 100.5 && x < 499.5) expect.unreachable(`${easing}: x ${x} at ${t} ms`)
      }
    }
  })
})

describe('rx, ry, sx and sy keyframes (12.5)', () => {
  it('keyframes sample rx, ry, sx and sy', () => {
    const at = sampler([
      anim({
        params: {
          kf: kf([
            { offset: 0, rx: 0, ry: 0, sx: 1, sy: 1 },
            { offset: 1, rx: 40, ry: 180, sx: 1.4, sy: 0.6 },
          ]),
        },
      }),
    ])
    const f = at(500)
    expect(f.rx).toBeCloseTo(20, 3)
    expect(f.ry).toBeCloseTo(90, 3)
    expect(f.sx).toBeCloseTo(1.2, 3)
    expect(f.sy).toBeCloseTo(0.8, 3)
    // at rest at an end none names: 0 and 1
    const half = sampler([anim({ params: { kf: kf([{ offset: 0.5, ry: 90, sx: 2 }]) } })])(0)
    expect(half.ry).toBeCloseTo(0, 6)
    expect(half.sx).toBeCloseTo(1, 6)
  })

  it('frameCss writes sx and sy as the player does', () => {
    expect(frameCss({ sx: 1.5 }).scale).toBe('1.5 1')
    expect(frameCss({ scale: 2, sy: 0.5 }).scale).toBe('2 1')
    expect(frameCss({ scale: 2, squash: 2, sx: 1.5 }).scale).toBe('1.5 4')
    // the HyperFrames writer carries them
    expect(lossOf('el', { visible: true, base: 1, sx: 1.2, sy: 0.9, rx: 10 })).toBeNull()
  })

  it("keyframes sample perspective as the frame's pz and the player writes it before the turn", () => {
    const at = sampler([
      anim({
        params: {
          kf: kf([
            { offset: 0, ry: -90, perspective: 600 },
            { offset: 1, ry: 0, perspective: 1000 },
          ]),
        },
      }),
    ])
    const f = at(500)
    expect(f.pz).toBeCloseTo(800, 3)
    expect(f.ry).toBeCloseTo(-45, 3)
    expect(frameCss(f).transform).toBe('perspective(800px) rotateX(0deg) rotateY(-45deg)')
    // at rest where none names it: the depth every turn had (1600), clamped to 200–20000
    expect(
      sampler([anim({ params: { kf: kf([{ offset: 0.5, perspective: 50, rx: 10 }]) } })])(0).pz,
    ).toBe(1600)
    expect(
      sampler([anim({ params: { kf: kf([{ offset: 0, perspective: 50, rx: 10 }]) } })])(0).pz,
    ).toBe(200)
    // the HyperFrames writer carries it
    expect(lossOf('el', { visible: true, base: 1, rx: 10, pz: 600 })).toBeNull()
  })

  it('an additive step drops perspective', () => {
    const f = sampler([
      anim({
        params: {
          kf: kf([
            { offset: 0, x: 4, perspective: 500 },
            { offset: 1, x: 4 },
          ]),
          add: true,
        },
      }),
    ])(500)
    expect(f.x).toBeCloseTo(4, 3)
    expect(f.pz).toBeUndefined()
  })
})

describe('the AI guides (12.7)', () => {
  it('the guides name the extras', () => {
    const notes = ANIMATION_NOTES.join('\n')
    for (const part of [
      'rx, ry',
      'perspective',
      'sx, sy',
      'spring(',
      'back(',
      'elastic(',
      'params.origin',
      'noiseTurn',
      'params.add',
      'params.orient',
    ])
      expect(notes).toContain(part)
    for (const part of ['params.origin', 'params.add', 'params.orient', 'spring('])
      expect(VIDEO_MOTION_GUIDE).toContain(part)
  })
})
