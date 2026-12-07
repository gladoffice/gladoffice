// SPDX-License-Identifier: Apache-2.0
// Website flagship fixes, part 2 (docs/spec/motion.md, 9.24): scrubbed effects with their
// own parameters, pins that carry every later element, backdrops as tall as the page, the
// first and the last page colours, numbers in words and the plates' distance.
import { describe, expect, it } from 'vitest'
import { createImage, createPage, createShape, createText } from '../utils/factory'
import type { CanvasElement, ElementAnimation, GroupElement, Page } from '../types'
import { countToken, countUpAt, valueFrames } from './countup'
import { EFFECTS } from './effects/index'
import { effectRow } from './catalogue'
import { samplePage } from './sample'
import { scrollMath } from './scroll'
import { buildTimeline, compileEffect } from './timeline'

const W = 1440
const VH = 900
const CTX = { width: W, height: 4000, seed: 'site' }
const fx = (effect: ElementAnimation['effect'], over: Partial<ElementAnimation> = {}) =>
  ({ effect, duration: 1000, delay: 0, trigger: 'scroll', order: 0, ...over }) as ElementAnimation
const group = (id: string, y: number, height: number, children: CanvasElement[] = [], over = {}) =>
  ({
    id,
    type: 'group',
    x: 0,
    y,
    width: W,
    height,
    rotation: 0,
    opacity: 1,
    children,
    ...over,
  }) as GroupElement
const section = (
  id: string,
  y: number,
  height: number,
  children: CanvasElement[] = [],
  over = {},
) => group(id, y, height, children, { role: 'section', ...over })
const page = (elements: CanvasElement[], over: Partial<Page> = {}): Page => ({
  ...createPage(),
  height: 4000,
  elements,
  ...over,
})
const seen = (p: Page, v: number, id: string) =>
  samplePage(p, 0, { ...CTX, view: { top: v, height: VH } }).get(id)

describe('scrubbed effects take their own parameters', () => {
  it('a page scrub compiles a whole-page window', () => {
    const tape = createShape({ id: 'tape', x: 0, y: 0, width: 76, height: 900 })
    tape.animation = fx('scroll-scrub', {
      path: 'M0 230 L0 0',
      params: {
        of: 'path',
        over: 'page',
      },
    })
    const step = buildTimeline(page([tape]), CTX).scrub![0]!
    expect(step.over).toBe('page')
    expect(step.w).toEqual([0, 0, 4000, -1])
    expect(step.kf![0]?.y).toBe(230)
    expect(step.kf!.at(-1)?.y).toBe(0)
  })

  const pic = (params: Record<string, string | number | boolean>) => ({
    ...createImage({ id: 'pic', x: 100, y: 100, width: 800, height: 600 }),
    animation: fx('scroll-scrub', { easing: 'linear', params }),
  })

  it("a scrubbed effect's own parameters are written with of. before them", () => {
    const sepia = buildTimeline(
      page([section('s', 1000, 900, [pic({ of: 'colour-in', 'of.from': 'sepia' })])]),
      CTX,
    ).scrub![0]!
    expect(sepia.kf![0]).toMatchObject({ sepia: 1 })
    expect(sepia.kf![0]!.gray).toBeUndefined()
    // the wipe comes from the side it is given
    const own = compileEffect(
      { effect: 'wipe', duration: 1000, trigger: 'auto', params: { from: 'right' } },
      { ...pic({}), y: 1100 },
      CTX,
    )
    const right = buildTimeline(
      page([section('s', 1000, 900, [pic({ of: 'wipe', 'of.from': 'right', to: 0.8 })])]),
      CTX,
    ).scrub![0]!
    expect(right.kf).toEqual(own.kf)
    // the window keeps its own from and to
    right.w!.forEach((n, i) => expect(n).toBeCloseTo([1000, -1, 1720, -0.2][i]!, 6))
  })

  it('a scroll step placed on the page names the section it is measured against', () => {
    const cut = {
      ...createImage({ id: 'cut', x: 0, y: 1100, width: 400, height: 300 }),
      animation: fx('scroll-scrub', { params: { of: 'fade' } }),
    }
    const far = {
      ...createImage({ id: 'far', x: 0, y: 1100, width: 400, height: 300 }),
      depth: -1,
      animation: fx('scroll-parallax'),
    }
    // a decoration at the section's top is not the section
    const deco = createShape({ id: 'deco', x: 0, y: 1000, width: W, height: 80 })
    const t = buildTimeline(page([deco, section('s', 1000, 900), cut, far]), CTX)
    expect(t.scrub![0]!.sec).toBe('s')
    expect(t.scroll![0]!.sec).toBe('s')
    // inside its section, or a section itself, it needs none
    const inside = buildTimeline(page([section('s', 1000, 900, [cut])]), CTX)
    expect(inside.scrub![0]!.sec).toBeUndefined()
  })

  it('old files read from and to as the window', () => {
    const s = buildTimeline(
      page([section('s', 1000, 900, [pic({ of: 'fade', from: 0.2, to: 0.6 })])]),
      CTX,
    ).scrub![0]!
    s.w!.forEach((n, i) => expect(n).toBeCloseTo([1180, -0.8, 1540, -0.4][i]!, 6))
  })

  it("before its window a scrubbed element shows its effect's first frame", () => {
    // not pinned: the window starts half way through the band's passage
    const p = page([
      section('s', 1000, 900, [pic({ of: 'colour-in', 'of.from': 'sepia', from: 0.5 })]),
    ])
    const before = seen(p, 0, 'pic')!
    expect(before.opacity).toBe(0)
    expect(before.sepia).toBe(1)
    // a later slice of a pin waits in the same first frame
    const later = {
      ...createImage({ id: 'later', x: 0, y: 100, width: 400, height: 300 }),
      animation: fx('scroll-scrub', {
        params: { of: 'colour-in', 'of.from': 'sepia', from: 0.5, to: 1 },
      }),
    }
    const q = page([
      section('stage', 900, 900, [later], {
        animation: fx('pin-scrub', { params: { length: 2 } }),
      }),
    ])
    for (const v of [0, 900, 900 + 800]) {
      const s = seen(q, v, 'later')!
      expect(s.opacity, String(v)).toBe(0)
      expect(s.sepia, String(v)).toBe(1)
    }
  })
})

describe('pins carry every later element', () => {
  const stage = (height = 900) =>
    section('stage', 900, height, [], { animation: fx('pin-scrub', { params: { length: 2 } }) })

  it('a pin moves the elements below its section whatever their nesting', () => {
    const p = page([
      stage(),
      // a column group from the top of the page to its end, its parts above and below
      group('column', 0, 4000, [
        createShape({ id: 'top-part', x: 0, y: 100, width: 100, height: 100 }),
        createShape({ id: 'low-part', x: 0, y: 2500, width: 100, height: 100 }),
      ]),
      createText({ id: 'after', x: 0, y: 2000, width: 400, height: 80, text: 'Next' }),
    ])
    const pin = buildTimeline(p, CTX).pins![0]!
    expect(pin.below).toEqual(expect.arrayContaining(['after', 'low-part']))
    expect(pin.below).not.toContain('column')
    expect(pin.below).not.toContain('top-part')
    // after the pin, everything below has moved down by its length
    expect(seen(p, 5000, 'low-part')?.y).toBe(1800)
    expect(seen(p, 5000, 'top-part')?.y).toBeUndefined()
  })

  it('a page-tall decoration runs on with the pinned section', () => {
    const p = page([createShape({ id: 'frame', x: 20, y: 0, width: 1400, height: 4000 }), stage()])
    expect(buildTimeline(p, CTX).pins![0]!.below).toContain('frame')
    // half way through the pin it has kept up with the section, and with the page after it
    expect(seen(p, 1800, 'frame')?.y).toBe(900)
    expect(seen(p, 1800, 'stage')?.y).toBe(900)
    expect(seen(p, 5000, 'frame')?.y).toBe(1800)
    // before the pin, as designed
    expect(seen(p, 500, 'frame')?.y ?? 0).toBe(0)
  })

  it('what follows a short pinned band comes with it, so no gap opens below it', () => {
    const p = page([
      stage(300),
      createText({ id: 'next', x: 0, y: 1300, width: 400, height: 80, text: 'Next' }),
    ])
    // the band pins at 900; 500 px into the pin the text below it is still 100 px under it
    expect(seen(p, 1400, 'stage')?.y).toBe(500)
    expect(seen(p, 1400, 'next')?.y).toBe(500)
    // a reveal sees it where it is on the screen
    const m = scrollMath(buildTimeline(p, CTX).pins!, VH, 4000)
    expect(m.at(1300, 1400)).toBe(1800)
    expect(m.at(1300)).toBe(1300 + 1800)
  })

  it('a sticking element is left to its stick', () => {
    const p = page([
      {
        ...createImage({ id: 'sky', x: 0, y: 0, width: W, height: 4000 }),
        animation: fx('fixed-backdrop'),
      },
      stage(),
    ])
    expect(buildTimeline(p, CTX).pins![0]!.below).not.toContain('sky')
  })
})

describe('background effects', () => {
  it('a fixed backdrop as tall as the page stays on the screen to the end of the page', () => {
    const p = page([
      {
        ...createImage({ id: 'sky', x: 0, y: 0, width: W, height: 4000 }),
        animation: fx('fixed-backdrop'),
      },
    ])
    expect(seen(p, 1500, 'sky')?.y).toBe(1500)
    expect(seen(p, 3100, 'sky')?.y).toBe(3100)
  })

  it("the first page colour blends from the page's own", () => {
    const p = page(
      [
        section('a', 0, 1000),
        section('b', 1000, 1000, [], {
          animation: fx('scroll-theme', { params: { color: '#446688', blend: true } }),
        }),
      ],
      { background: '#000000' },
    )
    const steps = buildTimeline(p, CTX).scrub!.filter((s) => s.color)
    const m = scrollMath([], VH, 4000)
    // the centre a quarter viewport before b's top: half way from the page's black
    expect(m.theme(steps, 1000 - 450 - 225)).toBe('rgb(34,51,68)')
    expect(m.theme(steps, 1000 - 450)).toBe('#446688')
  })

  it("a page colour near the page's end changes by the end of the page", () => {
    const p = page([
      section('a', 0, 3800),
      section('end', 3800, 200, [], {
        animation: fx('scroll-theme', { params: { color: '#112233' } }),
      }),
    ])
    const steps = buildTimeline(p, CTX).scrub!.filter((s) => s.color)
    const m = scrollMath([], VH, 4000)
    // the viewport's top goes no further than 3100; its centre never reaches 3800
    expect(m.theme(steps, 3100)).toBe('#112233')
    expect(m.theme(steps, 2000)).toBeNull()
  })
})

describe('numbers in words', () => {
  it('a number before a hyphen and a unit word counts, in a text of any length', () => {
    expect(countUpAt('45-minute sample programme', 0)).toBe('0-minute sample programme')
    expect(
      valueFrames('Book a 45-minute loom tour, or sit at a loom for a day.', 0, 3)?.number,
    ).toBe('45')
  })

  it('a currency code before the number and a list after it do not stop a count', () => {
    expect(countUpAt('NZD 65, 2 h', 0)).toBe('NZD 0, 2 h')
    expect(countUpAt('NZD65', 0)).toBe('NZD0')
    expect(countToken('USD 1,200')?.value).toBe(1200)
    // the first number counts
    expect(valueFrames('NZD 65, 2 h', 0, 3)?.number).toBe('65')
  })

  it('codes, ranges and long sentences that do not open with a number still do not count', () => {
    for (const text of [
      'A4',
      'v2',
      'abc123',
      'IPX7',
      '#DFE8E5',
      '10-20',
      'Nov 14, 2026',
      'Tip 14, 2026',
      'A sentence that is much longer than any figure, with 48 in it',
    ])
      expect(countToken(text), text).toBeNull()
    // a month far from the number leaves a value bound to the scroll alone
    expect(
      valueFrames('Open in May for the long summer season: we lay 45 tables by the sea', 0, 3)
        ?.number,
    ).toBe('45')
  })
})

describe('plate register', () => {
  const kf = (width: number, height: number, distance?: number) =>
    EFFECTS['plate-register']!.keyframes!({
      box: { x: 0, y: 0, width, height, rotation: 0 },
      page: { width: 1440, height: 900 },
      params: { ...EFFECTS['plate-register']!.params, ...(distance ? { distance } : {}) },
      seed: 7,
      depth: null,
      duration: 1100,
      type: 'image',
    })
  const reach = (frames: ReturnType<typeof kf>) =>
    Math.hypot(...(frames[0]!.plates as [number, number]))

  it("plate register's distance scales with the element", () => {
    // the standard: 12–24 px whatever the size
    expect(reach(kf(1200, 800))).toBeGreaterThanOrEqual(11)
    expect(reach(kf(1200, 800))).toBeLessThanOrEqual(25)
    // 4 % of the shorter side, give or take a third
    const big = reach(kf(1200, 800, 4))
    expect(big).toBeGreaterThan(32 * (2 / 3) - 1)
    expect(big).toBeLessThan(32 * (4 / 3) + 1)
    expect(reach(kf(600, 400, 4))).toBeCloseTo(big / 2, -0.5)
  })

  it('the Animate panel offers the distance', () => {
    const p = effectRow('plate-register')!.params!.find((x) => x.key === 'distance')
    expect(p).toMatchObject({ control: 'range', min: 0, unit: '%' })
  })
})
