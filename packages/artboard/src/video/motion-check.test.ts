// SPDX-License-Identifier: Apache-2.0
// The motion checker (docs/spec/motion/checker.md): each check on tiny documents.
import { describe, expect, it } from 'vitest'
import type { AudioClip, CanvasElement, ElementAnimation, GroupElement, Page } from '../types'
import { createGroup, createImage, createShape, createText } from '../utils/factory'
import { motionCheck, type MotionCheckId, type MotionCheckOptions } from './motion-check'
import { createMap } from '../map/build'
import { GEO } from '../map/fixtures/geo'

const W = 1920
const H = 1080

type Scene = Partial<Page> & { elements: CanvasElement[]; advanceAfter: number }

const doc = (scenes: Scene[], audio?: AudioClip[]) => ({
  width: W,
  height: H,
  pages: scenes.map((s, i) => ({ id: `p${i}`, background: '#ffffff', ...s })) as Page[],
  ...(audio ? { audio } : {}),
})

const step = (over: Partial<ElementAnimation>): ElementAnimation => ({
  effect: 'fade',
  duration: 400,
  delay: 0,
  trigger: 'auto',
  order: 0,
  at: 0,
  ...over,
})

/** a keyframes step: frames as written (`offset` 0-1), at `at` for `duration` ms */
const kf = (frames: Record<string, unknown>[], at: number, duration: number, order = 0) =>
  step({ effect: 'keyframes', at, duration, order, params: { kf: JSON.stringify(frames) } })

const shape = (id: string, x: number, animations: ElementAnimation[] = [], w = 200) =>
  createShape({ id, x, y: 400, width: w, height: 200, fill: '#336699', animations })

const text = (id: string, words: string, animations: ElementAnimation[] = [], y = 100) =>
  createText({ id, text: words, x: 100, y, width: 1200, height: 100, fontSize: 64, animations })

const photo = (
  id: string,
  animations: ElementAnimation[] = [],
  over: Record<string, unknown> = {},
) =>
  createImage({
    id,
    src: `asset:${id}.webp`,
    x: 0,
    y: 0,
    width: W,
    height: H,
    naturalAspect: W / H,
    animations,
    ...over,
  })

/** something moving from `at` for `ms` (a shape gliding 400 px) */
const mover = (id: string, at: number, ms: number) =>
  shape(id, 100, [
    kf(
      [
        { offset: 0, x: 0 },
        { offset: 1, x: 400 },
      ],
      at,
      ms,
    ),
  ])

/** a final scene that holds 2.5 s after its arrival */
const endCard = (): Scene => ({
  advanceAfter: 3000,
  elements: [text('end', 'The end', [step({ effect: 'fade', at: 0, duration: 500 })])],
})

const run = (d: ReturnType<typeof doc>, opts?: MotionCheckOptions) => motionCheck(d, opts)
const of = (d: ReturnType<typeof doc>, check: MotionCheckId, opts?: MotionCheckOptions) =>
  run(d, opts).findings.filter((f) => f.check === check)

describe('fails', () => {
  it('a still stretch over 1.5 s fails and one over 1 s warns', () => {
    const long = of(
      doc([{ advanceAfter: 4000, elements: [mover('a', 0, 500)] }, endCard()]),
      'still',
    )
    expect(long).toHaveLength(1)
    expect(long[0]).toMatchObject({ level: 'fail', scene: 0 })
    expect(long[0]!.at).toBeGreaterThan(300)
    const mid = of(
      doc([{ advanceAfter: 1800, elements: [mover('a', 0, 600)] }, endCard()]),
      'still',
    )
    expect(mid.map((f) => f.level)).toEqual(['warn'])
    expect(
      of(doc([{ advanceAfter: 1400, elements: [mover('a', 0, 600)] }, endCard()]), 'still'),
    ).toEqual([])
  })

  it('the end hold and a marked breath are not still stretches', () => {
    // the last scene holds 2.5 s still after its arrival: that is its end hold
    expect(of(doc([endCard()]), 'still')).toEqual([])
    const scene = (notes?: string): Scene => ({
      advanceAfter: 2600,
      ...(notes ? { notes } : {}),
      elements: [mover('a', 0, 500), mover('b', 2300, 300)],
    })
    expect(of(doc([scene(), endCard()]), 'still').map((f) => f.level)).toEqual(['fail'])
    expect(of(doc([scene('breath 400-2400'), endCard()]), 'still')).toEqual([])
  })

  it('an end hold under a tenth of the film, at least 1 s and at most 2 s, after the last arrival fails', () => {
    // a 3 s film asks for 1 s: the phrase landing at 2.5 s holds 0.5 s
    const late = (land: number, length: number): Scene => ({
      advanceAfter: length,
      elements: [text('a', 'Book now', [step({ at: land - 500, duration: 500 })])],
    })
    const hold = of(doc([late(2500, 3000)]), 'end-hold')
    expect(hold).toHaveLength(1)
    expect(hold[0]).toMatchObject({ level: 'fail', scene: 0, at: 2500 })
    expect(hold[0]!.message).toContain('at least 1.00 s')
    expect(run(doc([late(2500, 3000)])).measures.endHold).toBe(500)
    expect(of(doc([late(2000, 3000)]), 'end-hold')).toEqual([])
    // 15 s: 1.5 s
    expect(of(doc([late(13400, 15000)]), 'end-hold')).toEqual([])
    expect(of(doc([late(13600, 15000)]), 'end-hold')[0]!.message).toContain('at least 1.50 s')
    // 40 s: never more than 2 s
    expect(of(doc([late(38000, 40000)]), 'end-hold')).toEqual([])
    expect(of(doc([late(38100, 40000)]), 'end-hold')).toHaveLength(1)
    expect(of(doc([endCard()]), 'end-hold')).toEqual([])
  })

  it('the end hold never asks for a last scene longer than its clip plays', () => {
    // the trial of 2026-12-11: a 4.5 s clip, the caption landing at 3.7 s; lengthening the
    // scene would have frozen the clip (video_clip)
    const clip = {
      id: 'c',
      type: 'media',
      kind: 'video',
      src: 'asset:c.mp4',
      x: 0,
      y: 0,
      width: W,
      height: H,
      rotation: 0,
      opacity: 1,
      duration: 5000,
      clip: { offset: 500 },
    } as unknown as CanvasElement
    const caption = text('t', 'Book now', [step({ at: 3200, duration: 500 })])
    const [hold] = of(doc([{ advanceAfter: 4500, elements: [clip, caption] }]), 'end-hold')
    expect(hold!.fix).toContain('setSceneLength { page: 0, clip: "c" }')
    expect(hold!.fix).toContain('by 3500 ms')
    expect(hold!.fix).not.toContain('lengthen')
    const looped = { ...clip, loop: true } as CanvasElement
    const [free] = of(doc([{ advanceAfter: 4500, elements: [looped, caption] }]), 'end-hold')
    expect(free!.fix).toContain('lengthen the last scene to 4700 ms')
  })

  it('a fade or dissolve between scenes fails as a crossfade', () => {
    for (const effect of ['fade', 'dissolve'] as const) {
      const into = { ...endCard(), transition: { effect, duration: 500 } }
      const found = of(
        doc([{ advanceAfter: 1000, elements: [mover('a', 0, 1000)] }, into]),
        'crossfade',
      )
      expect(found).toMatchObject([{ level: 'fail', scene: 1, time: 1000 }])
    }
    const wipe = { ...endCard(), transition: { effect: 'wipe' as const, duration: 500 } }
    expect(
      of(doc([{ advanceAfter: 1000, elements: [mover('a', 0, 1000)] }, wipe]), 'crossfade'),
    ).toEqual([])
  })

  it('a whole-scene uniform slow push as the only move fails', () => {
    const glide = kf(
      [
        { offset: 0, scale: 1, ease: 'glide' },
        { offset: 1, scale: 1.06 },
      ],
      0,
      4000,
    )
    const pushed: Scene = {
      advanceAfter: 4000,
      elements: [photo('plate', [glide]), text('t', 'A harbour at dusk', [step({ at: 300 })])],
    }
    const found = of(doc([pushed, endCard()]), 'slow-push')
    expect(found).toMatchObject([{ level: 'fail', scene: 0, ids: ['plate'] }])
    // the page camera's push-in over the scene is the same move
    const camera: Scene = {
      advanceAfter: 4000,
      camera: { move: 'push-in', amount: 0.05 },
      elements: [photo('plate'), text('t', 'A harbour at dusk', [step({ at: 300 })])],
    }
    expect(of(doc([camera, endCard()]), 'slow-push')).toHaveLength(1)
  })

  it('a push that changes speed, or a subject acting in the shot, is not a uniform slow push', () => {
    const punch = kf(
      [
        { offset: 0, scale: 1, ease: 'reveal' },
        { offset: 0.2, scale: 1.06, ease: 'glide' },
        { offset: 1, scale: 1.08 },
      ],
      0,
      4000,
    )
    expect(
      of(
        doc([{ advanceAfter: 4000, elements: [photo('plate', [punch])] }, endCard()]),
        'slow-push',
      ),
    ).toEqual([])
    const glide = kf(
      [
        { offset: 0, scale: 1, ease: 'glide' },
        { offset: 1, scale: 1.06 },
      ],
      0,
      4000,
    )
    const boat = shape('boat', 100, [
      kf(
        [
          { offset: 0, x: 0 },
          { offset: 1, x: 600 },
        ],
        1000,
        2000,
      ),
    ])
    expect(
      of(
        doc([{ advanceAfter: 4000, elements: [photo('plate', [glide]), boat] }, endCard()]),
        'slow-push',
      ),
    ).toEqual([])
  })
})

describe('warnings', () => {
  it('a text read too briefly warns', () => {
    const brief = { ...text('t', 'Five words fit this line'), time: { start: 0, end: 1000 } }
    const found = of(
      doc([{ advanceAfter: 2000, elements: [brief, mover('a', 0, 2000)] }, endCard()]),
      'read-time',
    )
    expect(found).toMatchObject([{ level: 'warn', scene: 0, ids: ['t'] }])
    expect(found[0]!.message).toContain('needs 2.00 s')
  })

  it('a scene over 6 s warns, and not a declared single-shot explainer', () => {
    const found = of(
      doc([{ advanceAfter: 7000, elements: [mover('a', 0, 7000)] }, endCard()]),
      'shot-length',
    )
    expect(found).toMatchObject([{ level: 'warn', scene: 0 }])
    const explainer = (notes: string) =>
      of(doc([{ advanceAfter: 9000, notes, elements: [mover('a', 0, 9000)] }]), 'shot-length')
    expect(explainer('key 4000\nexplainer')).toEqual([])
    expect(explainer('an explainer of light')).toHaveLength(1)
  })

  it('a declared hero film is not warned for shot length, camera or transition variety', () => {
    // video-motion guide 1, Hero form: one continuous shot (here 7 s) and a cut into the end card
    const take = (notes?: string): Scene => ({
      advanceAfter: 7000,
      ...(notes ? { notes } : {}),
      elements: [mover('a', 0, 7000)],
    })
    const checks = ['shot-length', 'transition-kinds', 'hard-cuts', 'camera-kinds', 'camera-repeat']
    const found = (d: ReturnType<typeof doc>) =>
      run(d)
        .findings.filter((f) => checks.includes(f.check))
        .map((f) => f.check)
    const plain = found(doc([take(), take(), endCard()]))
    expect(plain).toEqual(
      expect.arrayContaining(['shot-length', 'transition-kinds', 'camera-kinds']),
    )
    expect(found(doc([take('hero'), take(), endCard()]))).toEqual([])
    // the word in a sentence is not the line
    expect(found(doc([take('a hero shot'), take(), endCard()]))).toEqual(plain)
    // the rest still holds: a still stretch fails
    const still: Scene = { advanceAfter: 4000, notes: 'hero', elements: [shape('s', 100)] }
    expect(of(doc([still, endCard()]), 'still')).toMatchObject([{ level: 'fail' }])
  })

  it('many elements moving at once warn', () => {
    const els = [0, 1, 2, 3].map((i) =>
      shape(
        `s${i}`,
        100 + i * 300,
        [
          kf(
            [
              { offset: 0, y: 0 },
              { offset: 1, y: 300 },
            ],
            500,
            600,
          ),
        ],
        100,
      ),
    )
    const found = of(
      doc([{ advanceAfter: 2000, elements: [...els, shape('still', 1700, [], 100)] }, endCard()]),
      'movers',
    )
    expect(found).toHaveLength(1)
    expect(found[0]!.ids).toHaveLength(4)
  })

  it('one kind of transition and mostly plain cuts warn', () => {
    const still = (): Scene => ({ advanceAfter: 1000, elements: [shape('s', 100)] })
    const d = doc([still(), still(), still(), endCard()])
    expect(run(d).measures.seams).toEqual(['cut', 'cut', 'cut'])
    expect(of(d, 'transition-kinds')).toHaveLength(1)
    expect(of(d, 'hard-cuts')).toHaveLength(1)
  })

  it('grid-push between pages with the same ground warns', () => {
    const grid = { effect: 'grid-push', duration: 800 } as Page['transition']
    const ground = (fill: string) =>
      createShape({ id: 'g', deco: 'ground', x: 0, y: 0, width: W, height: H, fill })
    const scene = (over: Partial<Scene> = {}): Scene => ({
      advanceAfter: 2000,
      elements: [mover('m', 0, 1500)],
      ...over,
    })
    // the same page background
    const same = of(doc([scene(), scene({ transition: grid }), endCard()]), 'same-ground-grid-push')
    expect(same).toHaveLength(1)
    expect(same[0]).toMatchObject({ level: 'warn', scene: 1, time: 2000 })
    // the same ground element's fill over different backgrounds, case aside
    const filled = (bg: string, fill: string, tr?: Page['transition']): Scene =>
      scene({
        background: bg,
        elements: [ground(fill), mover('m', 0, 1500)],
        ...(tr ? { transition: tr } : {}),
      })
    expect(
      of(
        doc([filled('#000000', '#BFE0CF'), filled('#ffffff', '#bfe0cf', grid), endCard()]),
        'same-ground-grid-push',
      ),
    ).toHaveLength(1)
    // different grounds, or another transition, do not warn
    expect(
      of(
        doc([scene(), scene({ background: '#12494f', transition: grid }), endCard()]),
        'same-ground-grid-push',
      ),
    ).toHaveLength(0)
    expect(
      of(
        doc([scene(), scene({ transition: { effect: 'push', duration: 600 } }), endCard()]),
        'same-ground-grid-push',
      ),
    ).toHaveLength(0)
  })

  it('few camera kinds and the same move three shots in a row warn', () => {
    const pushed = (): Scene => ({
      advanceAfter: 2000,
      elements: [
        photo('plate', [
          kf(
            [
              { offset: 0, scale: 1, ease: 'reveal' },
              { offset: 0.3, scale: 1.1, ease: 'glide' },
              { offset: 1, scale: 1.12 },
            ],
            0,
            2000,
          ),
        ]),
      ],
    })
    const d = doc([pushed(), pushed(), pushed(), endCard()])
    expect(run(d).measures.camera.slice(0, 3)).toEqual([['push'], ['push'], ['push']])
    expect(of(d, 'camera-kinds')).toHaveLength(1)
    expect(of(d, 'camera-repeat')).toMatchObject([{ scene: 2 }])
  })

  it('a parallax camera, layers wider than the frame each moving its own amount, is a camera move', () => {
    /** a ridge as wide as the frame and more, gliding `dx` px over the scene */
    const ridge = (id: string, y: number, dx: number) =>
      createShape({
        id,
        x: -300,
        y,
        width: W + 600,
        height: H - y,
        fill: '#336699',
        animations: [
          kf(
            [
              { offset: 0, x: 0 },
              { offset: 1, x: dx },
            ],
            0,
            1500,
          ),
        ],
      })
    const layers = [ridge('far', 500, 80), ridge('mid', 650, 160), ridge('near', 800, 300)]
    const loose: Scene = { advanceAfter: 1500, elements: layers }
    expect(run(doc([loose, endCard()])).measures.camera[0]).toEqual(['lateral'])
    // the same layers in a group over the whole frame
    const group = {
      ...createShape({ id: 'g', x: 0, y: 0, width: W, height: H }),
      type: 'group',
      children: [ridge('far', 500, 80), ridge('mid', 650, 160), ridge('near', 800, 300)],
    } as unknown as GroupElement
    const grouped: Scene = { advanceAfter: 1500, elements: [group] }
    expect(run(doc([grouped, endCard()])).measures.camera[0]).toEqual(['lateral'])
    // one wide layer moving is no camera
    const one: Scene = { advanceAfter: 1500, elements: [ridge('near', 800, 300)] }
    expect(run(doc([one, endCard()])).measures.camera[0]).toEqual(['hold'])
  })

  it("a map's camera move counts as a camera move", () => {
    // the map covers half the frame: its View group is still the scene's camera
    const map = createMap(
      {},
      GEO,
      {
        region: 'world',
        camera: [{ view: 'world' }, { view: { lat: 48, lon: 2, zoom: 4 }, at: 0, duration: 2000 }],
      },
      { x: 480, y: 270, width: 960, height: 540 },
    )
    const scene: Scene = { advanceAfter: 3000, elements: [map] }
    // a fourfold zoom is a dive, not a hold
    expect(run(doc([scene, endCard()])).measures.camera[0]).toEqual(['dive'])
  })

  it('a camera move that also blurs keeps its kind, and a blur alone is a rack', () => {
    const blurred = (frames: Record<string, unknown>[]): Scene => ({
      advanceAfter: 2000,
      elements: [photo('plate', [kf(frames, 0, 2000)])],
    })
    const push = blurred([
      { offset: 0, scale: 1, blur: 0 },
      { offset: 1, scale: 1.2, blur: 6 },
    ])
    const rack = blurred([
      { offset: 0, blur: 0 },
      { offset: 1, blur: 6 },
    ])
    expect(run(doc([push, rack, endCard()])).measures.camera.slice(0, 2)).toEqual([
      ['push'],
      ['rack'],
    ])
  })

  it('the same entrance on most texts warns', () => {
    const texts = [0, 1, 2, 3].map((i) =>
      text(`t${i}`, 'Word', [step({ effect: 'rise', at: i * 200 })], 100 + i * 150),
    )
    const found = of(doc([{ advanceAfter: 3000, elements: texts }]), 'entrance-variety')
    expect(found).toHaveLength(1)
    expect(found[0]!.message).toContain('4 of 4 text entrances are rise')
  })

  it('one easing and duration on most steps warns', () => {
    const els = [0, 1, 2, 3, 4, 5].map((i) =>
      shape(`s${i}`, i * 300, [step({ effect: 'fade', at: i * 300, duration: 400 })], 100),
    )
    expect(of(doc([{ advanceAfter: 4000, elements: els }]), 'easing-monotony')).toHaveLength(1)
  })

  it('an exit not shorter than its entrance warns', () => {
    const el = shape('s', 100, [
      step({ effect: 'fade', at: 0, duration: 300 }),
      step({ effect: 'fade-out', at: 1000, duration: 300, order: 1 }),
    ])
    expect(
      of(doc([{ advanceAfter: 2000, elements: [el] }, endCard()]), 'exit-length'),
    ).toMatchObject([{ ids: ['s'] }])
    const quick = shape('s', 100, [
      step({ effect: 'fade', at: 0, duration: 400 }),
      step({ effect: 'fade-out', at: 1000, duration: 200, order: 1 }),
    ])
    expect(of(doc([{ advanceAfter: 2000, elements: [quick] }, endCard()]), 'exit-length')).toEqual(
      [],
    )
  })

  it('overshoot on text warns', () => {
    const bouncy = text('t', 'Hello', [
      kf(
        [
          { offset: 0, scale: 0.5, ease: 'spring-bouncy' },
          { offset: 1, scale: 1 },
        ],
        0,
        600,
      ),
    ])
    expect(of(doc([{ advanceAfter: 3000, elements: [bouncy] }]), 'overshoot')).toMatchObject([
      { ids: ['t'] },
    ])
    const calm = text('t', 'Hello', [
      kf(
        [
          { offset: 0, scale: 0.5, ease: 'reveal' },
          { offset: 1, scale: 1 },
        ],
        0,
        600,
      ),
    ])
    expect(of(doc([{ advanceAfter: 3000, elements: [calm] }]), 'overshoot')).toEqual([])
  })

  it('text-led shots over 30 % warn', () => {
    const led = (): Scene => ({
      advanceAfter: 1500,
      elements: [shape('s', 1500), text('t', 'Only words move', [step({ at: 0, duration: 500 })])],
    })
    const d = doc([led(), led(), led(), endCard()])
    expect(run(d).measures.textLed).toBe(3)
    expect(of(d, 'text-led')).toHaveLength(1)
  })

  it("cuts off the music's beat warn", () => {
    const music: AudioClip[] = [
      { id: 'm', track: 'music', src: '', name: 'm', start: 0, duration: 9000, bpm: 120 },
    ]
    const scene = (ms: number): Scene => ({ advanceAfter: ms, elements: [mover('a', 0, ms)] })
    const off = of(doc([scene(1900), scene(2100), endCard()], music), 'off-beat')
    expect(off.map((f) => f.scene)).toEqual([1])
    expect(of(doc([scene(2000), scene(2000), endCard()], music), 'off-beat')).toEqual([])
    // a library piece's tempo comes from the lookup
    const piece: AudioClip[] = [
      { id: 'm', track: 'music', src: '', name: 'm', start: 0, duration: 9000, piece: 'p' },
    ]
    expect(
      of(doc([scene(1900), endCard()], piece), 'off-beat', { tempo: () => ({ bpm: 120 }) }),
    ).toHaveLength(1)
  })

  it('a loop on text warns', () => {
    const floating = text('t', 'Hello', [
      step({
        effect: 'float' as ElementAnimation['effect'],
        trigger: 'loop',
        at: undefined,
        duration: 3000,
      }),
    ])
    expect(of(doc([{ advanceAfter: 3000, elements: [floating] }]), 'text-loop')).toMatchObject([
      { ids: ['t'] },
    ])
  })

  it('a cut-out travelling against its photo warns, and not with the camera, breathing, as a wipe, on a drawn ground or breaking out of its frame', () => {
    const slide = (x: number) => [
      kf(
        [
          { offset: 0, x: 0 },
          { offset: 1, x },
        ],
        500,
        2000,
      ),
    ]
    const at = (els: CanvasElement[]) =>
      of(doc([{ advanceAfter: 4000, elements: els }]), 'cutout-travel')
    // its own plate: 40 px shows the subject twice
    expect(at([photo('plate'), photo('boat-cut', slide(40))])).toMatchObject([
      { level: 'warn', ids: ['boat-cut', 'plate'] },
    ])
    // a transplant: a small cut-out sailing 600 px across another photo
    const boat = (anims: ElementAnimation[]) =>
      photo('boat-cut', anims, { x: 300, y: 500, width: 400, height: 300, naturalAspect: 4 / 3 })
    expect(at([photo('sea'), boat(slide(600))])).toMatchObject([{ ids: ['boat-cut', 'sea'] }])
    // 30 px across another photo is under 3 % of the diagonal
    expect(at([photo('sea'), boat(slide(30))])).toEqual([])
    // the camera: a group carrying both moves
    const camera = {
      id: 'cam',
      type: 'group',
      x: 0,
      y: 0,
      width: W,
      height: H,
      rotation: 0,
      opacity: 1,
      children: [photo('sea'), boat([])],
      animations: slide(600),
    } as unknown as GroupElement
    expect(at([camera])).toEqual([])
    // breathing: scale about its own centre
    const breathe = kf(
      [
        { offset: 0, scale: 1 },
        { offset: 1, scale: 1.08 },
      ],
      0,
      4000,
    )
    expect(at([photo('sea'), boat([breathe])])).toEqual([])
    // a wipe: it grows past the frame in the scene's last second, and the cut lands under it
    const wipe = kf(
      [
        { offset: 0, x: 0, scale: 1 },
        { offset: 1, x: 700, scale: 6 },
      ],
      3200,
      800,
    )
    expect(at([photo('sea'), boat([wipe])])).toEqual([])
    // a drawn ground (an SVG) or a flat colour behind it: collage, sticker, product
    const drawn = photo('ground', [], { src: 'data:image/svg+xml;base64,PHN2Zy8+' })
    expect(at([drawn, boat(slide(600))])).toEqual([])
    expect(at([shape('flat', 0, [], W), boat(slide(600))])).toEqual([])
    // breaking out of a framed photo: its own plate does not cover the frame
    const framed = { x: 600, y: 200, width: 600, height: 400, naturalAspect: 1.5 }
    expect(at([photo('frame', [], framed), photo('pop-cut', slide(200), framed)])).toEqual([])
  })

  it('a photo zoomed past 1.15x its fitted size warns', () => {
    const zoom = photo('plate', [
      kf(
        [
          { offset: 0, scale: 1 },
          { offset: 1, scale: 1.3 },
        ],
        0,
        1000,
      ),
    ])
    const found = of(doc([{ advanceAfter: 3000, elements: [zoom] }]), 'magnification', {
      pictureSize: () => ({ width: 1536, height: 1024 }),
    })
    expect(found.map((f) => f.message)).toEqual([
      expect.stringContaining('1.30× its fitted size'),
      expect.stringContaining('screen px per source px'),
    ])
    const small = photo('plate', [
      kf(
        [
          { offset: 0, scale: 1 },
          { offset: 1, scale: 1.1 },
        ],
        0,
        1000,
      ),
    ])
    expect(of(doc([{ advanceAfter: 3000, elements: [small] }]), 'magnification')).toEqual([])
  })

  it('a large picture moving fast without blur warns, and with blur does not', () => {
    const box = { width: 960, height: 540, x: 0, y: 270 }
    const fast = photo(
      'p',
      [
        kf(
          [
            { offset: 0, x: 0 },
            { offset: 1, x: 1920 },
          ],
          0,
          500,
        ),
      ],
      box,
    )
    expect(of(doc([{ advanceAfter: 3000, elements: [fast] }]), 'heavy-fast')).toMatchObject([
      { ids: ['p'] },
    ])
    const blurred = photo(
      'p',
      [
        kf(
          [
            { offset: 0, x: 0, blur: 8 },
            { offset: 1, x: 1920, blur: 8 },
          ],
          0,
          500,
        ),
      ],
      box,
    )
    expect(of(doc([{ advanceAfter: 3000, elements: [blurred] }]), 'heavy-fast')).toEqual([])
  })
})

describe('groups', () => {
  it("a group's move carries its children on screen", () => {
    const child = shape('c', 0)
    const group = {
      id: 'g',
      type: 'group',
      x: 100,
      y: 0,
      width: 400,
      height: 600,
      rotation: 0,
      opacity: 1,
      children: [child],
      animations: [
        kf(
          [
            { offset: 0, x: 0 },
            { offset: 1, x: 300 },
          ],
          0,
          500,
        ),
      ],
    } as unknown as GroupElement
    // the child moves with its group: no still stretch while the group moves
    const m = run(doc([{ advanceAfter: 1400, elements: [group] }, endCard()])).measures
    expect(m.still.ms).toBeLessThan(1000)
    expect(m.still.ms).toBeGreaterThan(800)
  })
})

describe('subjects, turns and type (Remotion study)', () => {
  /** a headline over a subline, stacked as a slide's text block */
  const stack = (): CanvasElement[] => [
    createText({
      id: 'h',
      text: 'Big title',
      x: 100,
      y: 100,
      width: 1200,
      height: 140,
      fontSize: 120,
    }),
    createText({
      id: 's',
      text: 'A smaller line below',
      x: 100,
      y: 260,
      width: 1200,
      height: 60,
      fontSize: 48,
    }),
  ]
  const turner = (id: string) =>
    shape(id, 900, [
      kf(
        [
          { offset: 0, rotate: 0 },
          { offset: 1, rotate: 12 },
        ],
        300,
        1200,
      ),
    ])

  it('a headline stacked over a subline warns and over 40 % of the film fails', () => {
    const slide: Scene = { advanceAfter: 2000, elements: [...stack(), mover('a', 300, 1000)] }
    const plain: Scene = {
      advanceAfter: 2000,
      elements: [text('t', 'One phrase'), mover('a', 300, 1000)],
    }
    const all = of(doc([slide, slide, endCard()]), 'text-stack')
    expect(all).toMatchObject([{ level: 'fail' }])
    expect(run(doc([slide, slide, endCard()])).measures.textStack).toBeCloseTo(1, 1)
    expect(of(doc([slide, plain, plain, endCard()]), 'text-stack')).toMatchObject([
      { level: 'warn' },
    ])
    expect(of(doc([plain, plain, endCard()]), 'text-stack')).toEqual([])
    // the end card may stack its lines
    expect(of(doc([plain, { advanceAfter: 3000, elements: stack() }]), 'text-stack')).toEqual([])
  })

  const layer = (id: string, children: CanvasElement[], animations: ElementAnimation[] = []) =>
    createGroup({ id, x: 0, y: 0, width: W, height: H, children, animations })
  const push = () => [
    kf(
      [
        { offset: 0, scale: 1 },
        { offset: 1, scale: 1.3 },
      ],
      0,
      2000,
    ),
  ]
  const film = (elements: () => CanvasElement[]) => {
    const scene = (): Scene => ({ advanceAfter: 2000, elements: elements() })
    return of(doc([scene(), scene(), endCard()]), 'text-stack')
  }

  it('lettering on a pictured thing or in the filmed world is not a block with a caption', () => {
    const [h, s] = [() => stack()[0]!, () => stack()[1]!]
    expect(film(() => [layer('cam', [photo('p'), h()], push()), s()])).toEqual([])
    const slate = (children: CanvasElement[]) =>
      createGroup({ id: 'slate', x: 50, y: 50, width: 1300, height: 400, children })
    const board = () => photo('board', [], { width: 1300, height: 400 })
    expect(film(() => [slate([board(), h(), s()]), mover('a', 300, 1000)])).toEqual([])
    expect(film(() => [slate([board(), h()]), s(), mover('a', 300, 1000)])).toEqual([])
  })

  it('a small picture elsewhere in the group, or one behind the whole frame, makes no lettering', () => {
    const page = (picture: CanvasElement) =>
      createGroup({ id: 'page', x: 0, y: 0, width: W, height: H, children: [picture, ...stack()] })
    const logo = () => photo('logo', [], { x: 1710, y: 800, width: 64, height: 64 })
    expect(film(() => [page(logo()), mover('a', 300, 1000)])).toMatchObject([{ level: 'fail' }])
    expect(film(() => [page(photo('ground')), mover('a', 300, 1000)])).toMatchObject([
      { level: 'fail' },
    ])
  })

  it('a headline and subline in one camera layer or on a plain plate still fail', () => {
    expect(film(() => [layer('cam', [photo('p'), ...stack()], push())])).toMatchObject([
      { level: 'fail' },
    ])
    const plate = () =>
      createGroup({
        id: 'plate',
        x: 50,
        y: 50,
        width: 1300,
        height: 400,
        children: [shape('bg', 0, [], 1300), ...stack()],
      })
    expect(film(() => [plate(), mover('a', 300, 1000)])).toMatchObject([{ level: 'fail' }])
  })

  it('shots without an actor warn', () => {
    const words: Scene = {
      advanceAfter: 2000,
      elements: [text('t', 'Only words', [step({ at: 0 })])],
    }
    expect(of(doc([words, words, endCard()]), 'no-actor')).toHaveLength(1)
    const acted: Scene = { advanceAfter: 2000, elements: [mover('a', 300, 1000)] }
    expect(of(doc([acted, acted, acted, endCard()]), 'no-actor')).toEqual([])
    expect(run(doc([acted, acted, acted, endCard()])).measures.actorShots).toBeCloseTo(0.75)
  })

  it('shots without a turn warn', () => {
    const still: Scene = { advanceAfter: 2000, elements: [mover('a', 300, 1000)] }
    expect(of(doc([still, still, endCard()]), 'no-turn')).toHaveLength(1)
    const turning: Scene = { advanceAfter: 2000, elements: [turner('r')] }
    expect(of(doc([turning, turning, endCard()]), 'no-turn')).toEqual([])
  })

  it('an end card standing still for over 1.2 s warns', () => {
    expect(of(doc([endCard()]), 'end-still')).toMatchObject([{ level: 'warn', scene: 0 }])
    // a slow drift of 2 % keeps it alive, and the end hold stays 2.5 s
    const alive: Scene = {
      ...endCard(),
      elements: [
        ...endCard().elements,
        shape('d', 900, [
          kf(
            [
              { offset: 0, x: 0 },
              { offset: 1, x: 40 },
            ],
            0,
            3000,
          ),
        ]),
      ],
    }
    expect(of(doc([alive]), 'end-still')).toEqual([])
    expect(of(doc([alive]), 'end-hold')).toEqual([])
  })

  it('landings only and no crossing is noted', () => {
    const land = (id: string, y: number) =>
      createShape({
        id,
        x: 100,
        y,
        width: 100,
        height: 100,
        fill: '#336699',
        animations: [
          kf(
            [
              { offset: 0, x: -300, ease: 'reveal' },
              { offset: 1, x: 0 },
            ],
            300,
            600,
          ),
        ],
      })
    const landings: Scene = {
      advanceAfter: 3000,
      elements: [land('a', 100), land('b', 300), land('c', 500)],
    }
    expect(of(doc([landings]), 'landing-only')).toMatchObject([{ level: 'info' }])
    const cross = createShape({
      id: 'x',
      x: 100,
      y: 800,
      width: 100,
      height: 100,
      fill: '#336699',
      animations: [
        kf(
          [
            { offset: 0, x: 0, ease: 'glide' },
            { offset: 1, x: 900 },
          ],
          300,
          1500,
        ),
      ],
    })
    const crossing: Scene = { ...landings, elements: [...landings.elements, cross] }
    expect(of(doc([crossing]), 'landing-only')).toEqual([])
    expect(run(doc([crossing])).measures.moves).toMatchObject({ travel: 4, crossing: 1 })
  })
})

describe('jumps', () => {
  /** a scene of 2 s whose one shape plays `anim` */
  const scene = (anim: ElementAnimation): Scene => ({
    advanceAfter: 2000,
    elements: [shape('a', 100, [anim])],
  })
  /** a change of `field` from `from` to `to` within 10 ms at 1 s, held either side (a hold key) */
  const snapOf = (field: string, from: number, to: number) =>
    kf(
      [
        { offset: 0, [field]: from },
        { offset: 0.5, [field]: from },
        { offset: 0.505, [field]: to },
        { offset: 1, [field]: to },
      ],
      0,
      2000,
    )
  /** a step easing `field` to `to` by 400 ms, then one at 1 s that starts again from `from` */
  const restart = (field: string, from: number, to: number, easing?: string, at = 1000): Scene => ({
    advanceAfter: 2000,
    elements: [
      shape('a', 100, [
        kf(
          [
            { offset: 0, [field]: from },
            { offset: 1, [field]: to },
          ],
          0,
          400,
          0,
        ),
        {
          ...kf(
            [
              { offset: 0, [field]: from },
              { offset: 1, [field]: from },
            ],
            at,
            900,
            1,
          ),
          ...(easing ? { easing } : {}),
        } as ElementAnimation,
      ]),
    ],
  })

  it('a step starting away from where its element stands warns as a jump', () => {
    const found = of(doc([restart('x', 0, 400), endCard()]), 'jump')
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ level: 'warn', scene: 0, ids: ['a'] })
    expect(found[0]!.at).toBeGreaterThanOrEqual(990)
    expect(found[0]!.at).toBeLessThanOrEqual(1040)
  })

  it('the same move eased over its run is not a jump, nor is an element appearing at its time', () => {
    const glide = kf(
      [
        { offset: 0, x: 0 },
        { offset: 1, x: 400 },
      ],
      0,
      600,
    )
    expect(of(doc([scene(glide), endCard()]), 'jump')).toEqual([])
    const late = { ...shape('b', 600), time: { start: 1000 } } as CanvasElement
    const appear: Scene = { advanceAfter: 2000, elements: [mover('a', 0, 2000), late] }
    expect(of(doc([appear, endCard()]), 'jump')).toEqual([])
  })

  it('a snap written in a step’s keyframes, or a stepped easing at a seam, is not a jump', () => {
    expect(of(doc([scene(snapOf('x', 0, 400)), endCard()]), 'jump')).toEqual([])
    expect(of(doc([restart('x', 0, 400, 'steps(1)'), endCard()]), 'jump')).toEqual([])
    const stepped = { ...snapOf('x', 0, 400), easing: 'steps(2)' } as ElementAnimation
    expect(of(doc([scene(stepped), endCard()]), 'jump')).toEqual([])
    const stairs = kf(
      [
        { offset: 0, x: 0 },
        { offset: 1, x: 800 },
      ],
      0,
      2000,
    )
    expect(
      of(doc([scene({ ...stairs, easing: 'steps(4)' } as ElementAnimation), endCard()]), 'jump'),
    ).toEqual([])
  })

  it('a sudden change of opacity or size at a seam warns as a jump', () => {
    expect(of(doc([restart('opacity', 1, 0.4), endCard()]), 'jump')).toHaveLength(1)
    expect(of(doc([restart('scale', 1, 1.5), endCard()]), 'jump')).toHaveLength(1)
  })

  it('a jump between two frames is found at the frame that first shows it', () => {
    // at 30 fps a step starting at 1,067 ms first shows at the 1,100 ms frame
    const found = of(doc([restart('x', 0, 400, undefined, 1067), endCard()]), 'jump')
    expect(found).toHaveLength(1)
    expect(found[0]!.at).toBe(1100)
  })

  it('a horizontal line, a box with no height, still jumps', () => {
    const scene = restart('x', 0, 400)
    scene.elements[0] = { ...scene.elements[0]!, height: 0 }
    expect(of(doc([scene, endCard()]), 'jump')).toHaveLength(1)
  })

  it('a sudden change of width alone at a seam warns as a jump', () => {
    expect(of(doc([restart('sx', 1, 2), endCard()]), 'jump')).toHaveLength(1)
  })

  it('an element off screen or hidden by its clips in either frame does not jump', () => {
    // from far off the frame back onto it
    expect(of(doc([restart('x', 0, -1000), endCard()]), 'jump')).toEqual([])
    // from behind its group's clip back into it
    const group = {
      ...createShape({ id: 'g', x: 0, y: 300, width: 800, height: 400 }),
      type: 'group',
      clipShape: { inset: [0, 0, 0, 0] },
      children: restart('x', 0, 1200).elements,
    } as unknown as GroupElement
    expect(of(doc([{ advanceAfter: 2000, elements: [group] }, endCard()]), 'jump')).toEqual([])
    // the same group without its clip: the snap back is seen
    const open = { ...group, clipShape: undefined } as unknown as GroupElement
    expect(of(doc([{ advanceAfter: 2000, elements: [open] }, endCard()]), 'jump')).toHaveLength(1)
  })
})
