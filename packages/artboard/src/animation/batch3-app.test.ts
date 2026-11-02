// SPDX-License-Identifier: Apache-2.0
// Batch 3, the app and material half (docs/spec/motion.md, 9.12): app transitions and
// screen arrivals, tap-press, infinite-zoom, carve, drip, build-up, mesh-drift, film-burn.
// @vitest-environment jsdom
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { createDocument, createImage, createPage, createShape } from '../utils/factory'
import type {
  ArtboardDocument,
  CanvasElement,
  ElementAnimation,
  GroupElement,
  Page,
} from '../types'
import { arrivalQuery } from './arrive'
import { EFFECTS } from './effects/index'
import { carveFrame } from './effects/carve'
import { zoomCopies } from './effects/infinite-zoom'
import { TRANSITIONS } from './effects/transitions'
import { BATCH3_TRANSITIONS, CT_BOX, formOf } from './effects/transitions-b3'
import { frameAt, isRest, withEnds } from './frame'
import { HOOKS_SOURCE } from './hooks'
import { arrivalCss, exportAnimationCss, transitionAnimation, transitionCss } from './keyframes'
import { MATERIAL_SOURCE } from './material'
import { courses } from './orders'
import { PIECES_SOURCE } from './pieces'
import { PLAYER_SOURCE } from './player'
import { REDUCE_SOURCE, reduceTimeline } from './reduce'
import { samplePage } from './sample'
import { SEGMENT_SOURCE } from './segment'
import { buildTimeline } from './timeline'

const SIZE = { width: 1920, height: 1080 }
const CTX = { ...SIZE, seed: 'b3' }
const anim = (over: Partial<ElementAnimation> = {}): ElementAnimation => ({
  effect: 'fade',
  duration: 1000,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})
const page = (elements: CanvasElement[]): Page => ({ ...createPage(), elements })
const picture = (a: Partial<ElementAnimation>, over: Partial<CanvasElement> = {}) =>
  ({
    ...createImage({ src: 'a.png' }),
    id: 'p',
    x: 100,
    y: 100,
    width: 800,
    height: 600,
    animation: anim(a),
    ...over,
  }) as CanvasElement
const at = (el: CanvasElement, t: number) => samplePage(page([el]), t, CTX).get(el.id)!
const r2 = (n: number | undefined) => Math.round((n ?? 0) * 100) / 100

const ENTRANCES = ['carve', 'drip', 'build-up', 'film-burn'] as const

describe('app transitions', () => {
  const frames = (id: string, params: Record<string, string | boolean> = {}) =>
    withEnds(BATCH3_TRANSITIONS[id]!.keyframes!({ params } as never))
  const mid = (id: string, o: number, params: Record<string, string | boolean> = {}) =>
    frameAt(frames(id, params), o)

  it('shared-axis slides in on its axis and fades in from 30 %', () => {
    const x = frames('shared-axis')
    expect(x[0]).toMatchObject({ o: 0, x: 30, opacity: 0 })
    expect(mid('shared-axis', 0.2).opacity).toBe(0)
    expect(mid('shared-axis', 0.6).opacity).toBeGreaterThan(0)
    const y = frames('shared-axis', { axis: 'y' })
    expect(y[0]).toMatchObject({ y: 30, opacity: 0 })
    expect(y[0]!.x).toBeUndefined()
  })

  it('shared-axis z grows in; back forms reverse the move', () => {
    expect(frames('shared-axis', { axis: 'z' })[0]).toMatchObject({ scale: 0.8, opacity: 0 })
    expect(frames('shared-axis', { back: true })[0]).toMatchObject({ x: -30 })
    expect(frames('shared-axis', { axis: 'y', back: true })[0]).toMatchObject({ y: -30 })
    expect(frames('shared-axis', { axis: 'z', back: true })[0]).toMatchObject({ scale: 1.1 })
    expect(frames('container-transform', { back: true })[0]).toMatchObject({
      opacity: 0,
      scale: 0.96,
    })
  })

  it('fade-through waits 30 %, then fades in from 0.92', () => {
    expect(mid('fade-through', 0.25)).toMatchObject({ opacity: 0, scale: 0.92 })
    expect(mid('fade-through', 0.65).opacity).toBeGreaterThan(0.3)
    expect(BATCH3_TRANSITIONS['fade-through']!.duration).toBe(300)
  })

  it('container-transform grows from its box; the CSS reads the box from variables', () => {
    const f = frames('container-transform')
    expect(f[0]!.inset).toEqual(CT_BOX)
    expect(f.at(-1)!.inset).toEqual([0, 0, 0, 0])
    expect(mid('container-transform', 0.15).opacity).toBeLessThan(1)
    const css = transitionCss(['container-transform'])
    expect(css).toContain(
      'clip-path:inset(var(--ct-t,38%) var(--ct-r,10%) var(--ct-b,38%) var(--ct-l,10%))',
    )
  })

  it('the app transitions and film-burn end at rest', () => {
    const forms = [
      ['shared-axis', {}],
      ['shared-axis', { axis: 'y' }],
      ['shared-axis', { axis: 'z' }],
      ['shared-axis', { back: true }],
      ['container-transform', {}],
      ['container-transform', { back: true }],
      ['fade-through', {}],
      ['film-burn', {}],
    ] as const
    for (const [id, params] of forms) {
      const f = frames(id, params as never)
      const end = f.at(-1)!
      expect(isRest(end), `${id} ${JSON.stringify(params)}`).toBe(true)
      expect(f[0]!.opacity ?? 1, id).toBeLessThan(1)
      expect(BATCH3_TRANSITIONS[id]!.reduced).toBe('fade')
    }
    expect(Object.keys(BATCH3_TRANSITIONS).sort()).toEqual([
      'container-transform',
      'fade-through',
      'film-burn',
      'shared-axis',
    ])
    // in the registry the show plays from, and never picked at random
    for (const id of Object.keys(BATCH3_TRANSITIONS)) expect(TRANSITIONS[id]).toBeDefined()
  })

  it('film-burn burns in: a seeded hole spreads while the page settles from warm', () => {
    const f = frames('film-burn')
    expect(f[0]!.bright).toBeGreaterThan(2)
    expect(f[0]!.sepia).toBeGreaterThan(0)
    expect(f[0]!.polygon!.length).toBe(56)
    expect(frames('film-burn')).toEqual(f)
    expect(transitionCss(['film-burn'])).toMatch(/brightness\(3\) grayscale\(0\) sepia\(0\.7\)/)
  })

  it("a transition's params pick its played form", () => {
    expect(formOf('shared-axis')).toBe('shared-axis')
    expect(formOf('shared-axis', { axis: 'y' })).toBe('shared-axis-y')
    expect(formOf('shared-axis', { axis: 'z' }, true)).toBe('shared-axis-z-back')
    expect(formOf('container-transform', {}, true)).toBe('container-transform-back')
    expect(formOf('fade-through', {}, true)).toBe('fade-through')
    // no back form: nothing plays going back
    expect(formOf('push', {}, true)).toBeNull()
    expect(formOf('push')).toBe('push')
    expect(transitionAnimation('shared-axis', 300, 'full', '', { axis: 'y' })).toBe(
      'artboard-tr-shared-axis-y 300ms cubic-bezier(0.2,0,0,1) both',
    )
    expect(transitionAnimation('shared-axis', 300, 'reduced', '', { axis: 'y' })).toMatch(
      /^artboard-tr-fade 200ms/,
    )
    expect(transitionCss(['shared-axis-z-back'])).toMatch(
      /^@keyframes artboard-tr-shared-axis-z-back\{0%\{/,
    )
  })

  it('an export carries a batch-3 transition only when it plays it', () => {
    expect(exportAnimationCss([])).not.toContain('artboard-tr-shared-axis')
    expect(exportAnimationCss([])).not.toContain('artboard-tr-film-burn')
    const used = exportAnimationCss([
      transitionAnimation('shared-axis', 300, 'full', '', { axis: 'y' }),
    ])
    expect(used).toContain('@keyframes artboard-tr-shared-axis-y{')
    expect(used).not.toContain('@keyframes artboard-tr-shared-axis{')
    // arrivals: a class for each form the page's links bring, its time from a variable
    const css = arrivalCss(['shared-axis-back', 'fade'])
    expect(css).toContain('@keyframes artboard-tr-shared-axis-back{')
    expect(css).toContain(
      '[data-artboard-page].artboard-arrive-shared-axis-back{animation:artboard-tr-shared-axis-back var(--arrive-ms,300ms) cubic-bezier(0.2,0,0,1) both}',
    )
    expect(css).toContain('.artboard-arrive-fade{animation:artboard-tr-fade var(--arrive-ms,300ms)')
    expect(arrivalCss([])).toBe('')
  })
})

describe('screen arrivals', () => {
  function app(): ArtboardDocument {
    const d = createDocument({ width: 400, height: 800 })
    d.kind = 'app'
    d.pages.push(createPage(), createPage())
    const [a, b, c] = d.pages as [Page, Page, Page]
    b.transition = { effect: 'shared-axis', duration: 300 }
    c.transition = { effect: 'container-transform', duration: 360 }
    a.elements = [createShape({ id: 'card', x: 40, y: 200, width: 320, height: 160 })]
    return d
  }

  it("arrivals: forward plays the next screen's transition, back the left screen's back form", () => {
    const d = app()
    expect(arrivalQuery(d, 0, 1)).toBe('?tr=shared-axis&ms=300')
    expect(arrivalQuery(d, 1, 0)).toBe('?tr=shared-axis-back&ms=300')
    expect(arrivalQuery(d, 2, 1)).toBe('?tr=container-transform-back&ms=360')
    // a screen without a transition: nothing going there
    expect(arrivalQuery(d, 1, 0, undefined)).not.toBe('')
    d.pages[1]!.transition = { effect: 'push', duration: 500 }
    expect(arrivalQuery(d, 1, 0)).toBe('')
    expect(arrivalQuery(d, 0, 1)).toBe('?tr=push&ms=500')
    delete d.pages[1]!.transition
    expect(arrivalQuery(d, 0, 1)).toBe('')
    // reduced motion is the page's to decide; random and morph pick their played form
    d.pages[1]!.transition = { effect: 'morph', duration: 400 }
    expect(arrivalQuery(d, 0, 1)).toBe('?tr=fade&ms=400')
  })

  it("container-transform arrivals start from the tapped element's box", () => {
    const d = app()
    // the card: 40, 200, 320 × 160 on a 400 × 800 screen
    expect(arrivalQuery(d, 0, 2, 'card')).toBe('?tr=container-transform&ms=360&box=25,10,55,10')
    // without the element: the default box
    expect(arrivalQuery(d, 0, 2)).toBe('?tr=container-transform&ms=360')
    // a group's child is placed in its group
    const group = {
      ...createShape({ id: 'g', x: 100, y: 400, width: 200, height: 200 }),
      type: 'group',
      children: [createShape({ id: 'kid', x: 0, y: 0, width: 100, height: 80 })],
    } as unknown as GroupElement
    d.pages[0]!.elements.push(group)
    expect(arrivalQuery(d, 0, 2, 'kid')).toBe('?tr=container-transform&ms=360&box=50,50,40,25')
  })
})

describe('tap-press', () => {
  it('is an interaction on the hover trigger that scales to 0.97', () => {
    const e = EFFECTS['tap-press']!
    expect(e.kind).toBe('hover')
    expect(e.duration).toBe(120)
    expect(e.reduced).toBe('none')
    expect(e.pptx).toBeNull()
    const el = picture({ effect: 'tap-press', trigger: 'hover', duration: 120 })
    const t = buildTimeline(page([el]), CTX)
    expect(t.hover?.[0]?.kf?.at(-1)?.scale).toBe(0.97)
    // at rest unless pressed
    expect(samplePage(page([el]), 0, CTX).get('p')!.scale ?? 1).toBe(1)
    expect(samplePage(page([el]), 0, { ...CTX, hover: ['p'] }).get('p')!.scale).toBe(0.97)
    expect(reduceTimeline(t, 'reduced').hover).toBeUndefined()
  })
})

describe('infinite-zoom', () => {
  const el = () =>
    picture({ effect: 'infinite-zoom', trigger: 'loop', duration: 8000, params: { fy: 40 } })

  it('infinite-zoom loops seamlessly through nested copies', () => {
    const t = buildTimeline(page([el()]), CTX)
    const s = t.loops![0]!
    expect(s.kind).toBe('loop')
    // a picture zooms inside its frame (2.4, Inside the frame): its box never scales
    expect(s.kf ?? []).toEqual([])
    expect(s.pieces ?? []).toEqual([])
    const part = (name: string) => withEnds(s.parts!.find((p) => p.part === name)!.kf)
    // copies until they are under 2 % of the box: ratio 3 gives 4, drawn in the frame
    expect(s.parts!.map((p) => p.part)).toEqual(['picture', 'copy-1', 'copy-2', 'copy-3', 'copy-4'])
    expect(zoomCopies({ ratio: 3 })).toBe(4)
    const f = part('picture')
    // scales by ratio^p: halfway √3, at the end 3; the frame clips it, no clip of its own
    expect(r2(frameAt(f, 0.5).scale)).toBe(1.73)
    expect(r2(f.at(-1)!.scale)).toBe(3)
    expect(f.every((k) => k.inset === undefined)).toBe(true)
    // the focus stays put: translate = (focus − centre)(1 − scale) in % of the box
    expect(r2(f.at(-1)!.yp)).toBe(r2((40 - 50) * (1 - 3)))
    // the first copy ends exactly where the picture started; the next copy where the first did
    const first = part('copy-1')
    const second = part('copy-2')
    expect(r2(first.at(-1)!.scale)).toBe(1)
    expect(r2(first.at(-1)!.xp)).toBe(0)
    expect(r2(first.at(-1)!.yp)).toBe(0)
    expect(r2(second.at(-1)!.scale)).toBe(r2(first[0]!.scale))
    expect(r2(second.at(-1)!.yp)).toBe(r2(first[0]!.yp))
    // a loop: at rest at its start, the same frame each period
    expect(isRest(f[0]!)).toBe(true)
    const loopStart = 0
    const partAt = (ms: number) => samplePage(page([el()]), ms, CTX).get('p@picture')
    expect(partAt(loopStart + 2000)).toEqual(partAt(loopStart + 10000))
    expect(at(el(), 2000).scale ?? 1).toBe(1)
    expect(EFFECTS['infinite-zoom']!.reduced).toBe('none')
    expect(EFFECTS['infinite-zoom']!.pptx).toBeNull()
  })

  it('on anything but a picture the element zooms, clipped to its box, through ghost copies', () => {
    const group = picture(
      { effect: 'infinite-zoom', trigger: 'loop', duration: 8000, params: { fy: 40 } },
      { type: 'shape' } as Partial<CanvasElement>,
    )
    const s = buildTimeline(page([group]), CTX).loops![0]!
    expect(s.parts ?? []).toEqual([])
    expect(s.pieces!.length).toBe(4)
    for (const p of s.pieces!)
      expect([p.look, p.x, p.y, p.w, p.h]).toEqual(['ghost', 0, 0, 800, 600])
    const f = withEnds(s.kf!)
    expect(r2(f.at(-1)!.scale)).toBe(3)
    expect(f.at(-1)!.inset!.map(r2)).toEqual([26.67, 33.33, 40, 33.33])
  })
})

describe('carve', () => {
  it("carve's last filter frame leaves the element as it is", () => {
    const first = carveFrame(0, 12, 35, 4)
    const most = carveFrame(7, 12, 35, 4)
    const last = carveFrame(11, 12, 35, 4)
    expect(first.elevation).toBe(90)
    expect(most.elevation).toBeCloseTo(35, 0)
    expect(most.depth).toBeCloseTo(4, 1)
    expect(last).toMatchObject({ elevation: 90, depth: 0 })
    // a flat surface lights at one half: no change to the element
    for (const k of [0, 3, 7, 11]) {
      const f = carveFrame(k, 12, 35, 4)
      expect(f.kd * Math.sin((f.elevation * Math.PI) / 180)).toBeCloseTo(0.5, 6)
    }
  })

  it('carve fades in and steps through its filter frames, then lets go', () => {
    const el = picture({ effect: 'carve', duration: 1400 })
    const [s] = buildTimeline(page([el]), CTX).auto
    const f = withEnds(s!.kf!)
    expect(f[0]).toMatchObject({ opacity: 0, carve: 0 })
    expect(Math.max(...f.map((k) => k.carve ?? -1))).toBe(11)
    expect(f.at(-1)!.carve).toBe(11)
    expect(at(el, 700).carve).toBeGreaterThan(3)
    expect(at(el, 2000).carve).toBeUndefined()
  })
})

describe('drip', () => {
  it('drip reveals from the top with drips ahead and ends whole', () => {
    const el = picture({ effect: 'drip', duration: 1400 })
    const [s] = buildTimeline(page([el]), CTX).auto
    const f = withEnds(s!.kf!)
    const n = f[0]!.polygon!.length
    for (const k of f) expect(k.polygon!.length).toBe(n)
    // nothing at the start: the shape sits above the box
    expect(Math.max(...f[0]!.polygon!.filter((_, i) => i % 2 === 1))).toBeLessThanOrEqual(0)
    // midway the front is in the box, with fingers reaching further down
    const m = frameAt(f, 0.5).polygon!
    const ys = m.filter((_, i) => i % 2 === 1).slice(2)
    const sorted = [...ys].sort((a, b) => a - b)
    const front = sorted[Math.floor(ys.length / 2)]!
    expect(front).toBeGreaterThan(10)
    expect(Math.max(...ys) - front).toBeGreaterThan(5)
    // at the end the whole box shows
    expect(isRest(f.at(-1)!)).toBe(true)
    // seeded: the same each time, another element drips elsewhere
    const again = withEnds(buildTimeline(page([el]), CTX).auto[0]!.kf!)
    expect(again).toEqual(f)
    const other = withEnds(buildTimeline(page([{ ...el, id: 'q' }]), CTX).auto[0]!.kf!)
    expect(frameAt(other, 0.5).polygon).not.toEqual(m)
  })
})

describe('build-up', () => {
  it('build-up rises out of its bottom edge; courses go bottom first', () => {
    const el = picture({ effect: 'build-up', duration: 600 })
    const [s] = buildTimeline(page([el]), CTX).auto
    const f = withEnds(s!.kf!)
    expect(f[0]).toMatchObject({ yp: 100, inset: [0, 0, 100, 0] })
    // halfway: as far up as it is uncovered
    const m = frameAt(f, 0.5)
    expect(r2(m.yp)).toBe(r2(m.inset![2]))
    expect(isRest(f.at(-1)!)).toBe(true)
    // separate elements: bands by their bottom edges, lowest first
    expect(
      courses([
        { x: 0, y: 0, width: 100, height: 100 },
        { x: 100, y: 5, width: 100, height: 100 },
        { x: 0, y: 100, width: 100, height: 100 },
        { x: 0, y: 200, width: 200, height: 50 },
      ]),
    ).toEqual([240, 240, 120, 0])
    expect(courses([], 100)).toEqual([])
  })

  it('a group lays its children in courses through the runtime pieces', () => {
    const group = {
      ...createShape({ id: 'g', x: 0, y: 0, width: 400, height: 300 }),
      type: 'group',
      children: [createShape({ id: 'a' }), createShape({ id: 'b' })],
      animation: anim({ effect: 'build-up', duration: 1000 }),
    } as unknown as CanvasElement
    const [s] = buildTimeline(page([group]), CTX).auto
    expect(s!.kf ?? []).toEqual([])
    expect(s!.seg).toMatchObject({ by: 'parts', co: true, st: 120, d: 600 })
    expect(s!.seg!.kf![0]).toMatchObject({ yp: 100, inset: [0, 0, 100, 0] })
  })
})

describe('mesh-drift', () => {
  it('mesh-drift is at rest at the start of each period and never shows an edge', () => {
    const el = picture({ effect: 'mesh-drift', trigger: 'loop', duration: 18000 })
    const s = buildTimeline(page([el]), CTX).loops![0]!
    // on a picture it is the picture inside its frame that drifts (2.4, Inside the frame)
    expect(s.kf ?? []).toEqual([])
    const f = withEnds(s.parts!.find((p) => p.part === 'picture')!.kf)
    expect(isRest(f[0]!)).toBe(true)
    expect(isRest(f.at(-1)!)).toBe(true)
    for (let i = 0; i <= 36; i++) {
      const k = frameAt(f, i / 36)
      const sc = k.scale ?? 1
      expect(sc).toBeLessThanOrEqual(1.12 + 1e-9)
      expect(Math.abs(k.hue ?? 0)).toBeLessThanOrEqual(8 + 1e-9)
      // the scaled picture still covers its frame: the pan within what the zoom adds
      const most = ((sc - 1) / 2) * 100 + 1e-6
      expect(Math.abs(k.xp ?? 0)).toBeLessThanOrEqual(most)
      expect(Math.abs(k.yp ?? 0)).toBeLessThanOrEqual(most)
      expect(k.inset).toBeUndefined()
    }
    // halfway it has drifted
    expect(frameAt(f, 0.5).scale).toBeGreaterThan(1.1)
    // on a shape the element drifts, clipped to its own box
    const shape = picture({ effect: 'mesh-drift', trigger: 'loop', duration: 18000 }, {
      type: 'shape',
    } as Partial<CanvasElement>)
    const g = withEnds(buildTimeline(page([shape]), CTX).loops![0]!.kf!)
    for (const n of frameAt(g, 0.5).inset!) expect(n).toBeGreaterThanOrEqual(-1e-6)
    expect(EFFECTS['mesh-drift']!.reduced).toBe('none')
  })
})

describe('film-burn (element)', () => {
  it('film-burn burns in with a light leak', () => {
    const el = picture({ effect: 'film-burn', duration: 1200 })
    const [s] = buildTimeline(page([el]), CTX).auto
    const f = withEnds(s!.kf!)
    expect(f[0]).toMatchObject({ opacity: 0 })
    expect(f[0]!.bright).toBeGreaterThan(2)
    expect(isRest(f.at(-1)!)).toBe(true)
    expect(s!.ov?.length).toBe(1)
    expect(s!.ov![0]!.st).toContain('mix-blend-mode:screen')
    expect(s!.ov![0]!.kf[0]!.opacity).toBe(0)
    expect(s!.ov![0]!.kf.at(-1)!.opacity).toBe(0)
  })
})

describe('all new effects', () => {
  it('the reduced form of every new entrance is a 200 ms fade; loops and the press are off', () => {
    for (const id of ENTRANCES) {
      const el = picture({ effect: id })
      const [s] = reduceTimeline(buildTimeline(page([el]), CTX), 'reduced').auto
      expect(s!.duration, id).toBe(200)
      expect(s!.kf, id).toEqual([
        { o: 0, opacity: 0 },
        { o: 1, opacity: 1 },
      ])
      expect([s!.seg, s!.ov], id).toEqual([undefined, undefined])
    }
    for (const id of ['infinite-zoom', 'mesh-drift'] as const) {
      const t = reduceTimeline(
        buildTimeline(page([picture({ effect: id, trigger: 'loop' })]), CTX),
        'reduced',
      )
      expect(t.loops, id).toBeUndefined()
    }
  })

  it('every new effect is registered with its PowerPoint form', () => {
    const want: Record<string, unknown> = {
      'tap-press': null,
      'infinite-zoom': null,
      carve: { effect: 'fade', lossy: true },
      drip: { effect: 'wipe', direction: 'top', lossy: true },
      'build-up': { effect: 'flyIn', direction: 'bottom', lossy: true },
      'mesh-drift': null,
      'film-burn': { effect: 'fade', lossy: true },
    }
    for (const [id, pptx] of Object.entries(want)) expect(EFFECTS[id]?.pptx, id).toEqual(pptx)
    expect(BATCH3_TRANSITIONS['shared-axis']!.pptx).toEqual({ effect: 'push', lossy: true })
    expect(BATCH3_TRANSITIONS['container-transform']!.pptx).toEqual({ effect: 'zoom', lossy: true })
    expect(BATCH3_TRANSITIONS['fade-through']!.pptx).toEqual({ effect: 'fade', lossy: true })
    expect(BATCH3_TRANSITIONS['film-burn']!.pptx).toEqual({ effect: 'fade', lossy: true })
  })

  it('the runtime fits the 14 KB budget', () => {
    const size = gzipSync(
      PLAYER_SOURCE +
        REDUCE_SOURCE +
        HOOKS_SOURCE +
        PIECES_SOURCE +
        MATERIAL_SOURCE +
        SEGMENT_SOURCE,
    ).length
    expect(size).toBeLessThan(14 * 1024)
  })
})
