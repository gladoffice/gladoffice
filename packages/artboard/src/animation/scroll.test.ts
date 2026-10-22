// SPDX-License-Identifier: Apache-2.0
// Batch 3, the scroll half (docs/spec/motion.md, 9.11): scroll scrub, pins, sticky stacks,
// horizontal tracks, fixed backdrops, page colours by section, hero fades, values bound to
// the scroll, marquees and tilting cards, as pure functions of the viewport.
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { createImage, createPage, createShape, createText } from '../utils/factory'
import type { CanvasElement, ElementAnimation, GroupElement, Page } from '../types'
import { buildTimeline, previewTimeline, type Step } from './timeline'
import { samplePage } from './sample'
import { reduceTimeline } from './reduce'
import { EFFECTS } from './effects/index'
import { PLAYER_SOURCE } from './player'
import { REDUCE_SOURCE } from './reduce'
import { HOOKS_SOURCE } from './hooks'
import { PIECES_SOURCE } from './pieces'
import { MATERIAL_SOURCE } from './material'
import { SEGMENT_SOURCE } from './segment'
import { SCROLL_SOURCE, scrollMath, scrollNeeded, simulatedScroll } from './scroll'

const W = 1440
const VH = 900
const CTX = { width: W, height: 4000, seed: 'site' }
const fx = (effect: ElementAnimation['effect'], over: Partial<ElementAnimation> = {}) =>
  ({
    effect,
    duration: 1000,
    delay: 0,
    trigger: 'scroll',
    order: 0,
    ...over,
  }) as ElementAnimation
const group = (over: Partial<GroupElement>): GroupElement => ({
  id: 'g',
  type: 'group',
  x: 0,
  y: 0,
  width: W,
  height: 900,
  rotation: 0,
  opacity: 1,
  children: [],
  ...over,
})
const section = (
  id: string,
  y: number,
  height: number,
  children: CanvasElement[] = [],
  over = {},
) => group({ id, y, height, role: 'section', children, ...over })
const page = (elements: CanvasElement[], over: Partial<Page> = {}): Page => ({
  ...createPage(),
  height: 4000,
  elements,
  ...over,
})
/** an element's state with the viewport's top at `v` (page px) */
const seen = (p: Page, v: number, id: string, opts = {}) =>
  samplePage(p, 0, { ...CTX, view: { top: v, height: VH }, ...opts }).get(id)
const close = (a: number | undefined, b: number, d = 0.01) =>
  expect(a ?? NaN).toBeCloseTo(b, -Math.log10(d))

describe('scroll math', () => {
  it("a window's progress is a pure function of the viewport", () => {
    const m = scrollMath([], VH)
    const step = { w: [100, 0, 1000, -0.5] } as Step
    // b = 1000 − 450 = 550
    expect(m.progress(step, 0)).toBe(0)
    expect(m.progress(step, 100)).toBe(0)
    close(m.progress(step, 325), 0.5)
    expect(m.progress(step, 550)).toBe(1)
    expect(m.progress(step, 9000)).toBe(1)
    // the same answer every time, in any order
    expect([550, 325, 100].map((v) => m.progress(step, v))).toEqual([1, 0.5, 0])
  })

  it('a pin holds its section for its length and moves the page below', () => {
    const m = scrollMath([{ id: 's', top: 900, height: 900, d: 0, dv: 2 }], VH)
    expect(m.extra).toBe(1800)
    expect(m.at(500)).toBe(500)
    // inside the pinned section: not moved down (the pin carries it)
    expect(m.at(1200)).toBe(1200)
    expect(m.at(1800)).toBe(3600)
    expect(m.at(2500)).toBe(4300)
    expect(m.pinY(0, 0)).toBe(0)
    expect(m.pinY(0, 900)).toBe(0)
    expect(m.pinY(0, 1800)).toBe(900)
    expect(m.pinY(0, 2700)).toBe(1800)
    expect(m.pinY(0, 5000)).toBe(1800)
    // two pins: the second starts after the first one's distance
    const two = scrollMath(
      [
        { id: 'a', top: 0, height: 900, d: 0, dv: 1 },
        { id: 'b', top: 2000, height: 900, d: 600, dv: 0 },
      ],
      VH,
    )
    expect(two.at(2000)).toBe(2900)
    expect(two.pinY(1, 2900 + 300)).toBe(300)
    expect(two.extra).toBe(1500)
  })

  it('steps in a pinned section follow the pin’s progress', () => {
    const m = scrollMath([{ id: 's', top: 900, height: 900, d: 0, dv: 2 }], VH)
    const step = { pin: 0, w: [0.5, 0, 1, 0] } as Step
    expect(m.progress(step, 900)).toBe(0)
    expect(m.progress(step, 900 + 900)).toBe(0)
    close(m.progress(step, 900 + 1350), 0.5)
    expect(m.progress(step, 900 + 1800)).toBe(1)
  })

  it('a fixed backdrop stays on the screen across its span and across pins', () => {
    const m = scrollMath([{ id: 's', top: 1800, height: 900, d: 0, dv: 1 }], VH)
    const step = { stick: [0, 3100] } as Step
    expect(m.stickY(step, 0)).toBe(0)
    expect(m.stickY(step, 1000)).toBe(1000)
    // the pin inside the span lengthens it
    expect(m.stickY(step, 3500)).toBe(3500)
    expect(m.stickY(step, 4000)).toBe(4000)
    expect(m.stickY(step, 9000)).toBe(4000)
  })

  it('scroll theme takes the colour of the section at the viewport’s centre; blend mixes by scroll', () => {
    const m = scrollMath([], VH)
    const steps = [
      { id: 'b', w: [1000, -1, 1000, -0.5], color: '#112233' },
      { id: 'c', w: [2000, -1, 2000, -0.5], color: '#446688', blend: true },
    ] as Step[]
    // the centre at 450: before the first, the page's own
    expect(m.theme(steps, 0)).toBeNull()
    expect(m.theme(steps, 600)).toBe('#112233')
    // the centre half a viewport before c's top: still b's
    expect(m.theme(steps, 1550 - 450)).toBe('#112233')
    // half way through the blend
    expect(m.theme(steps, 1775 - 450)).toBe('rgb(43,68,94)')
    expect(m.theme(steps, 2000 - 450)).toBe('#446688')
  })
})

describe('scroll effects on a page', () => {
  const hero = () =>
    createText({ id: 'title', x: 100, y: 1100, width: 800, height: 100, text: 'Hello' })

  it('scroll scrub plays its effect over its slice of the band and back', () => {
    const t = {
      ...hero(),
      animation: fx('scroll-scrub', { easing: 'linear', params: { of: 'fade', from: 0, to: 0.5 } }),
    }
    const p = page([section('s', 1000, 800, [{ ...t, y: 100 }])])
    // passage 0 at 1000 − 900 = 100; 0.5 at 1000 + 400 − 450 = 950
    close(seen(p, 0, 'title')?.opacity, 0)
    close(seen(p, 100, 'title')?.opacity, 0)
    close(seen(p, 525, 'title')?.opacity, 0.5, 0.05)
    close(seen(p, 950, 'title')?.opacity, 1)
    close(seen(p, 525, 'title')?.opacity, 0.5, 0.05)
    // without a viewport (the static state): as designed
    expect(seen(p, 0, 'title', { view: undefined })?.opacity).toBeUndefined()
  })

  it('scroll scrub of an effect that needs the pieces scrubs a fade', () => {
    const t = { ...hero(), animation: fx('scroll-scrub', { params: { of: 'text-rise' } }) }
    const tl = buildTimeline(page([t]), CTX)
    const s = tl.scrub![0]!
    expect(s.seg).toBeUndefined()
    expect(s.kf!.map((f) => f.opacity)).toEqual([0, 1])
  })

  it('scroll scrub rides a path', () => {
    const t = {
      ...hero(),
      animation: fx('scroll-scrub', {
        params: { of: 'path', from: 0, to: 1 },
        path: 'M0 0 L400 0',
      }),
    }
    const p = page([t])
    const half = seen(p, 1100 + 50 - 0.5 * 100 + 0 - 450, 'title')
    expect(half?.x).toBeGreaterThan(100)
    expect(half?.x).toBeLessThan(300)
  })

  it('a pinned section holds still for its length while the page below moves down', () => {
    const p = page([
      section(
        'stage',
        900,
        900,
        [createShape({ id: 'part', x: 0, y: 0, width: 100, height: 100 })],
        {
          animation: fx('pin-scrub', { params: { length: 2 } }),
        },
      ),
      createText({ id: 'below', x: 0, y: 2000, width: 400, height: 80, text: 'Next' }),
    ])
    const tl = buildTimeline(p, CTX)
    expect(tl.pins).toEqual([{ id: 'stage', top: 900, height: 900, d: 0, dv: 2, below: ['below'] }])
    expect(seen(p, 1800, 'stage')?.y).toBe(900)
    expect(seen(p, 5000, 'stage')?.y).toBe(1800)
    // placed lower by the pin, carried with it while it holds (docs/spec/motion.md, 9.24)
    expect(seen(p, 0, 'below')?.y).toBe(0)
    expect(seen(p, 1800, 'below')?.y).toBe(900)
    expect(seen(p, 5000, 'below')?.y).toBe(1800)
  })

  it('children of a pinned section scrub in their slices of the pin', () => {
    const part = {
      ...createShape({ id: 'part', x: 0, y: 0, width: 100, height: 100 }),
      animation: fx('scroll-scrub', { easing: 'linear', params: { of: 'fade', from: 0.5, to: 1 } }),
    }
    const p = page([
      section('stage', 900, 900, [part], { animation: fx('pin-scrub', { params: { length: 2 } }) }),
    ])
    close(seen(p, 900 + 900, 'part')?.opacity, 0)
    close(seen(p, 900 + 1350, 'part')?.opacity, 0.5, 0.05)
    close(seen(p, 900 + 1800, 'part')?.opacity, 1)
  })

  it('sticky stack cards stick in turn and the covered card shrinks and darkens', () => {
    const card = (id: string, y: number) => ({
      ...createShape({ id, x: 200, y, width: 1000, height: 500 }),
      animation: fx('sticky-stack'),
    })
    const p = page([
      section('stack', 0, 2400, [card('c0', 100), card('c1', 800), card('c2', 1500)]),
    ])
    // card 0 sticks at the top (gap 0), card 1 40 px lower, card 2 80 px lower
    expect(seen(p, 600, 'c0')?.y).toBe(500)
    expect(seen(p, 600, 'c1')?.y ?? 0).toBe(0)
    expect(seen(p, 800, 'c1')?.y).toBe(40)
    // the band ends at 2400: card 0 travels until its bottom meets it
    expect(seen(p, 9000, 'c0')?.y).toBe(2400 - 600)
    // card 0 is covered while card 1 comes from the viewport's bottom to its place
    expect(seen(p, 760 - 900 + 10, 'c0')?.scale ?? 1).toBeCloseTo(1, 2)
    close(seen(p, 760 - 450, 'c0')?.scale, 0.98)
    close(seen(p, 760, 'c0')?.scale, 0.96)
    close(seen(p, 760, 'c0')?.bright, 0.92)
    // the last card is never covered
    expect(seen(p, 9000, 'c2')?.scale).toBeUndefined()
  })

  it('h-scroll pins its band for the track’s overflow and slides it', () => {
    const track = {
      ...createShape({ id: 'track', x: 100, y: 200, width: 3000, height: 400 }),
      animation: fx('h-scroll'),
    }
    const p = page([section('gallery', 1000, 900, [track])])
    const tl = buildTimeline(p, CTX)
    // 100 + 3000 − (1440 − 100)
    expect(tl.pins).toEqual([{ id: 'gallery', top: 1000, height: 900, d: 1760, dv: 0, below: [] }])
    close(seen(p, 1000 + 880, 'track')?.x, -880)
    close(seen(p, 1000 + 2000, 'track')?.x, -1760)
    expect(seen(p, 1000 + 880, 'gallery')?.y).toBe(880)
    // a track that fits does nothing
    const fits = page([section('gallery', 1000, 900, [{ ...track, width: 1000 }])])
    expect(buildTimeline(fits, CTX).pins).toBeUndefined()
  })

  it('a fixed backdrop stays at its place on the screen while the page scrolls', () => {
    const sky = {
      ...createImage({ id: 'sky', x: 0, y: 0, width: W, height: 900 }),
      animation: fx('fixed-backdrop'),
    }
    const p = page([sky, section('a', 900, 900)])
    expect(seen(p, 1500, 'sky')?.y).toBe(1500)
    expect(seen(p, 9000, 'sky')?.y).toBe(4000 - 900)
    // span: section
    const own = { ...sky, y: 100, animation: fx('fixed-backdrop', { params: { span: 'section' } }) }
    const q = page([section('a', 900, 1800, [own])])
    expect(seen(q, 900 + 500, 'sky')?.y).toBe(500)
    expect(seen(q, 9000, 'sky')?.y).toBe(1800 - 1000)
  })

  it('scroll theme steps carry their section’s top and colour', () => {
    const p = page([
      section('a', 0, 1000),
      section('b', 1000, 1000, [], {
        animation: fx('scroll-theme', { params: { color: '#112233' } }),
      }),
    ])
    const s = buildTimeline(p, CTX).scrub!
    expect(s).toHaveLength(1)
    expect(s[0]).toMatchObject({ id: 'b', w: [1000, -1, 1000, -0.5], color: '#112233' })
  })

  it('scroll fade fades the hero as it leaves', () => {
    const t = createText({ id: 'h1', x: 100, y: 300, width: 800, height: 200, text: 'Nordlys' })
    const p = page([section('hero', 0, 900, [{ ...t, animation: fx('scroll-fade') }])])
    expect(seen(p, 0, 'h1')?.opacity).toBe(1)
    // over 0.7 viewports (630 px), linearly
    close(seen(p, 315, 'h1')?.opacity, 0.5)
    close(seen(p, 315, 'h1')?.scale, 0.98)
    close(seen(p, 315, 'h1')?.y, -20)
    close(seen(p, 2000, 'h1')?.opacity, 0)
  })

  it('scroll value reads from at the start and as written at the end', () => {
    const depth = createText({ id: 'd', x: 0, y: 100, width: 300, height: 60, text: '4,500 m' })
    const p = page([section('s', 1000, 800, [{ ...depth, animation: fx('scroll-value') }])])
    // passage 0 at 100, 1 at 1800
    expect(seen(p, 0, 'd')?.text).toBe('0 m')
    expect(seen(p, 950, 'd')?.text).toBe('2,250 m')
    expect(seen(p, 1800, 'd')?.text).toBe('4,500 m')
    const year = createText({ id: 'y', x: 0, y: 100, width: 300, height: 60, text: '2025' })
    const clock = createText({ id: 'c', x: 0, y: 200, width: 300, height: 60, text: 'at 21:48' })
    const q = page([
      { ...year, animation: fx('scroll-value', { params: { from: 1911, over: 'page' } }) },
      { ...clock, animation: fx('scroll-value', { params: { from: '05:07', over: 'page' } }) },
    ])
    // the whole page: v from 0 to 4000 − 900
    expect(seen(q, 0, 'y')?.text).toBe('1911')
    expect(seen(q, 3100, 'y')?.text).toBe('2025')
    expect(seen(q, 0, 'c')?.text).toBe('at 05:07')
    expect(seen(q, 1550, 'c')?.text).toBe('at 13:27')
    expect(seen(q, 3100, 'c')?.text).toBe('at 21:48')
  })

  it('reduced motion and static exports show the page as designed', () => {
    const t = { ...hero(), animation: fx('scroll-scrub') }
    const p = page([
      section('s', 1000, 900, [{ ...t, y: 100 }], { animation: fx('pin-scrub') }),
      { ...createImage({ id: 'sky', width: W, height: 900 }), animation: fx('fixed-backdrop') },
    ])
    const tl = buildTimeline(p, CTX)
    expect(tl.scrub?.length).toBeGreaterThan(0)
    const reduced = reduceTimeline(tl, 'reduced')
    expect(reduced.scrub).toBeUndefined()
    expect(reduced.pins).toBeUndefined()
    expect(scrollNeeded(reduced)).toBe(false)
    for (const motion of ['reduced', 'off'] as const) {
      const s = samplePage(p, 0, { ...CTX, motion, view: { top: 1500, height: VH } })
      expect(s.get('title')?.opacity).toBeUndefined()
      expect(s.get('sky')?.y).toBeUndefined()
    }
    const still = samplePage(p, 0, { ...CTX, final: true, view: { top: 1500, height: VH } })
    expect(still.get('title')).toEqual({ visible: true, base: 1 })
  })
})

describe('marquee and hover tilt', () => {
  it('a marquee slides by its width each period with a copy behind it', () => {
    const band = {
      ...createText({ id: 'm', x: 0, y: 100, width: 1440, height: 60, text: 'NEW · NEW · NEW' }),
      animation: fx('marquee', { trigger: 'loop', duration: 24000 }),
    }
    const tl = buildTimeline(page([band]), CTX)
    const s = tl.loops![0]!
    // 1440 px at 60 px/s
    expect(s.duration).toBe(24000)
    expect(s.kf).toEqual([
      { o: 0, x: 0 },
      { o: 1, x: -1440 },
    ])
    expect(s.pieces).toHaveLength(1)
    expect(s.pieces![0]).toMatchObject({ look: 'ghost', x: 1440, y: 0, w: 1440, h: 60 })
    const at = samplePage(page([band]), 6000, CTX).get('m')!
    close(at.x, -360)
    expect(at.pieces?.[0]?.frame.x).toBeCloseTo(-360, 1)
    // to the right: from the other side
    const right = buildTimeline(
      page([
        { ...band, animation: fx('marquee', { trigger: 'loop', params: { direction: 'right' } }) },
      ]),
      CTX,
    ).loops![0]!
    expect(right.kf!.at(-1)!.x).toBe(1440)
    expect(right.pieces![0]!.x).toBe(-1440)
    expect(reduceTimeline(tl, 'reduced').loops).toBeUndefined()
  })

  it('hover tilt turns towards the pointer and its sheen comes in', () => {
    const card = {
      ...createShape({ id: 'card', width: 400, height: 300 }),
      animation: fx('hover-tilt', { trigger: 'hover', duration: 160 }),
    }
    const tl = buildTimeline(page([card]), CTX)
    const s = tl.hover![0]!
    expect(s.kf!.at(-1)).toMatchObject({ rx: 4, ry: 0, pz: 800 })
    expect(s.parts?.map((p) => p.part)).toEqual(['sheen'])
    expect(samplePage(page([card]), 0, { ...CTX, hover: ['card'] }).get('card')).toMatchObject({
      rx: 4,
      ry: 0,
    })
  })
})

describe('the scroll runtime', () => {
  it('the scroll module is exported only when a page uses it', () => {
    const plain = buildTimeline(
      page([{ ...createImage({ id: 'i' }), animation: fx('scroll-parallax') }]),
      CTX,
    )
    expect(scrollNeeded(plain)).toBe(false)
    const fade = buildTimeline(
      page([{ ...createImage({ id: 'i' }), animation: fx('scroll-fade') }]),
      CTX,
    )
    expect(scrollNeeded(fade)).toBe(true)
  })

  it('the editor previews scrubbed steps as a simulated scroll', () => {
    const t = {
      ...createText({ id: 't', y: 1100, height: 100, text: 'x' }),
      animation: fx('scroll-scrub'),
    }
    const p = page([section('s', 1000, 800, [{ ...t, y: 100 }])])
    const sim = simulatedScroll(buildTimeline(p, CTX), VH)
    // passage 0 at 100, 0.5 at 950: 600 px/s
    expect(sim).toHaveLength(1)
    expect(sim[0]!.delay).toBeCloseTo((100 / 600) * 1000, 0)
    expect(sim[0]!.duration).toBeCloseTo((850 / 600) * 1000, 0)
    // the Animate pane's preview of a scroll effect is that simulation
    const prev = previewTimeline(p, ['t'], { effect: 'scroll-scrub', duration: 1000 }, CTX)
    expect(prev.auto.map((s) => s.id)).toEqual(['t'])
  })

  it('the runtime fits the 14 KB budget', () => {
    const all = gzipSync(
      PLAYER_SOURCE +
        REDUCE_SOURCE +
        HOOKS_SOURCE +
        PIECES_SOURCE +
        MATERIAL_SOURCE +
        SEGMENT_SOURCE +
        SCROLL_SOURCE,
    ).length
    expect(all).toBeLessThan(14 * 1024)
  })
})

describe('the registry', () => {
  it('has the scroll half of batch 3', () => {
    const kinds = Object.fromEntries(
      [
        'scroll-scrub',
        'pin-scrub',
        'sticky-stack',
        'h-scroll',
        'fixed-backdrop',
        'scroll-theme',
        'scroll-fade',
        'scroll-value',
        'marquee',
        'hover-tilt',
      ].map((id) => [id, EFFECTS[id]?.kind]),
    )
    expect(kinds).toEqual({
      'scroll-scrub': 'scroll',
      'pin-scrub': 'scroll',
      'sticky-stack': 'scroll',
      'h-scroll': 'scroll',
      'fixed-backdrop': 'scroll',
      'scroll-theme': 'scroll',
      'scroll-fade': 'scroll',
      'scroll-value': 'scroll',
      marquee: 'loop',
      'hover-tilt': 'hover',
    })
    for (const id of Object.keys(kinds)) expect(EFFECTS[id]!.pptx).toBeNull()
  })
})

describe('in-page links', () => {
  it('a link to an element follows the element when a template becomes a document', async () => {
    const { docFromTemplate } = await import('../utils/factory')
    const { copyPages } = await import('../utils/resize')
    const nav = createText({
      id: 'nav',
      text: 'Contact',
      link: { page: 'home', element: 'contact' },
    })
    const t = {
      id: 'website-t',
      name: 'T',
      category: 'website',
      width: 1440,
      height: 900,
      pages: [{ ...createPage(), id: 'home', elements: [nav, section('contact', 900, 900)] }],
    }
    const doc = docFromTemplate(t as never)
    const [home] = doc.pages
    const link = home!.elements[0]!.link as { page: string; element: string }
    expect(link.page).toBe(home!.id)
    expect(link.element).toBe(home!.elements[1]!.id)
    expect(link.element).not.toBe('contact')
    const [copy] = copyPages(doc)
    const moved = copy!.elements[0]!.link as { page: string; element: string }
    expect(moved).toEqual({ page: copy!.id, element: copy!.elements[1]!.id })
  })
})

describe('the website flagship fixes (docs/spec/motion.md, 9.21)', () => {
  it('a scrubbed draw-on hides its line and draws it by its length on the page', () => {
    const line = {
      ...createShape({ id: 'rule', x: 100, y: 1100, width: 1000, height: 500 }),
      stroke: '#000',
      strokeWidth: 4,
      animation: fx('scroll-scrub', {
        easing: 'linear',
        params: { of: 'draw-on', from: 0, to: 1 },
      }),
    }
    const p = page([section('s', 1000, 900, [{ ...line, y: 100 }])])
    const s = buildTimeline(p, CTX).scrub![0]!
    const stroke = s.parts!.find((x) => x.part === 'stroke')!
    // the outline's length on the page, as an entrance's draw-on gets it
    expect(stroke.len).toBe(3000)
    // before the band comes in: not drawn
    expect(
      samplePage(p, 0, { ...CTX, view: { top: 0, height: VH } }).get('rule@stroke')?.draw,
    ).toBe(0)
  })

  it('a scroll value near the page bottom reads as written at the end of the page', () => {
    const year = {
      ...createText({ id: 'year', x: 100, y: 3700, width: 400, height: 100, text: '2026' }),
      animation: fx('scroll-value', { params: { from: 1900 } }),
    }
    const p = page([section('s', 3600, 400, [{ ...year, y: 100 }])])
    // the page ends at 4000: the viewport's top goes no further than 3100
    expect(seen(p, 3100, 'year')?.text).toBe('2026')
    expect(seen(p, 2700, 'year')?.text).toBe('1900')
  })

  it('the first slice of a pinned section plays while the section comes in', () => {
    const first = {
      ...createShape({ id: 'first', x: 0, y: 0, width: 100, height: 100 }),
      animation: fx('scroll-scrub', { easing: 'linear', params: { of: 'fade', from: 0, to: 0.5 } }),
    }
    const later = {
      ...createShape({ id: 'later', x: 0, y: 200, width: 100, height: 100 }),
      animation: fx('scroll-scrub', { easing: 'linear', params: { of: 'fade', from: 0.5, to: 1 } }),
    }
    const p = page([
      section('stage', 900, 900, [first, later], {
        animation: fx('pin-scrub', { params: { length: 2 } }),
      }),
    ])
    // the section comes in from v = 0 (its top at the viewport's bottom) to 900 (the pin)
    close(seen(p, 0, 'first')?.opacity, 0)
    expect(seen(p, 450, 'first')!.opacity!).toBeGreaterThan(0.1)
    // its slice ends where it did: half way through the pin
    close(seen(p, 900 + 900, 'first')?.opacity, 1)
    // a later slice waits for its turn
    close(seen(p, 900, 'later')?.opacity, 0)
    close(seen(p, 900 + 1350, 'later')?.opacity, 0.5, 0.05)
  })
})

describe('the editor preview of scroll steps (review)', () => {
  it('previews a scrubbed draw-on, which moves only its parts', () => {
    const line = {
      ...createShape({ id: 'rule', x: 100, y: 100, width: 1000, height: 500 }),
      stroke: '#000',
      strokeWidth: 4,
      animation: fx('scroll-scrub', { params: { of: 'draw-on', from: 0, to: 1 } }),
    }
    const p = page([section('s', 1000, 900, [line])])
    const prev = previewTimeline(p, ['rule'], { effect: 'scroll-scrub', duration: 1000 }, CTX)
    expect(prev.auto.map((s) => s.id)).toEqual(['rule'])
    expect(prev.auto[0]!.parts?.some((x) => x.part === 'stroke')).toBe(true)
  })

  it("previews a pinned section's first slice from the section's arrival", () => {
    const first = {
      ...createShape({ id: 'first', x: 0, y: 0, width: 100, height: 100 }),
      animation: fx('scroll-scrub', { easing: 'linear', params: { of: 'fade', from: 0, to: 0.5 } }),
    }
    const p = page([
      section('stage', 900, 900, [first], {
        animation: fx('pin-scrub', { params: { length: 2 } }),
      }),
    ])
    const [step] = simulatedScroll(buildTimeline(p, CTX), VH, (s) => s.id === 'first')
    // the section's top reaches the viewport's bottom at v = 0; half the pin ends at 1800
    expect(step!.delay).toBeCloseTo(0, 0)
    expect(step!.duration).toBeCloseTo((1800 / 600) * 1000, 0)
  })
})
