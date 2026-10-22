// SPDX-License-Identifier: Apache-2.0
// Scroll and hover hooks for exported websites (docs/spec/motion.md, 6.2 and 6.3).
// @vitest-environment jsdom
import { gzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { artboardDrag, DRAG_SOURCE, dragNeeded } from './drag'
import { HIT_SOURCE, hitNeeded } from './hit'
import { artboardHooks, HOOKS_SOURCE } from './hooks'
import { artboardPlayer } from './player'
import type { Step } from './timeline'

type Stub = {
  currentTime: number | null
  playbackRate: number
  timeline: unknown
  play: () => void
}
let made: Stub[] = []
const fine = (on: boolean) =>
  (window.matchMedia = ((q: string) => ({ matches: q.includes('fine') ? on : false })) as never)

beforeEach(() => {
  made = []
  Object.assign(HTMLElement.prototype, {
    animate() {
      const a: Stub = {
        currentTime: 0,
        playbackRate: 1,
        timeline: null,
        play: vi.fn(),
        pause: vi.fn(),
      } as never
      made.push(a)
      return a
    },
  })
})
afterEach(() => {
  delete (HTMLElement.prototype as { animate?: unknown }).animate
  delete (globalThis as { ViewTimeline?: unknown }).ViewTimeline
  vi.useRealTimers()
})

const scroll: Step = {
  id: 'g',
  effect: 'scroll-parallax',
  duration: 1000,
  delay: 0,
  kind: 'scroll',
  kf: [
    { o: 0, y: -18 },
    { o: 1, y: 18 },
  ],
  ease: 'linear',
  add: true,
  hold: true,
  range: { top: 1000, height: 800 },
}

/** the viewport's height and the page's scroll position */
const view = (height: number, y: number) => {
  Object.defineProperty(window, 'innerHeight', { value: height, configurable: true })
  Object.defineProperty(window, 'scrollY', { value: y, configurable: true })
}

function frame() {
  const f = document.createElement('div')
  f.innerHTML = '<div data-el-id="g"></div><div data-el-id="b"><a href="#">b</a></div>'
  document.body.append(f)
  return f
}

describe.each([
  ['artboardHooks', artboardHooks],
  ['HOOKS_SOURCE (serialized)', new Function(`return ${HOOKS_SOURCE}`)() as typeof artboardHooks],
])('%s', (_, hooks) => {
  it('without scroll-driven animations, one scroll position a frame sets the time', () => {
    vi.useFakeTimers()
    fine(true)
    const f = frame()
    view(800, 0)
    const h = hooks(f, artboardPlayer(f, { auto: [], clicks: [] }), {
      auto: [],
      clicks: [],
      scroll: [scroll],
    })
    h.fit(0.5)
    // the band is at 500–900 px on screen: (0 + 800 − 500) / (800 + 400)
    expect(made[0]!.currentTime).toBeCloseTo(250, 6)
    view(800, 300)
    window.dispatchEvent(new Event('scroll'))
    vi.advanceTimersByTime(20)
    // (300 + 800 − 500) / (800 + 400)
    expect(made[0]!.currentTime).toBeCloseTo(500, 6)
  })

  it('touch devices move half as far', () => {
    vi.useFakeTimers()
    fine(false)
    const f = frame()
    view(800, 0)
    const h = hooks(f, artboardPlayer(f, { auto: [], clicks: [] }), {
      auto: [],
      clicks: [],
      scroll: [scroll],
    })
    h.fit(0.5)
    // scrolled past the band: progress 1 moves half as far, to 0.75 of the run
    view(800, 1700)
    window.dispatchEvent(new Event('scroll'))
    vi.advanceTimersByTime(20)
    expect(made[0]!.currentTime).toBeCloseTo(750, 6)
  })

  it('with scroll-driven animations, a view timeline follows an unscaled stand-in for the band', () => {
    fine(true)
    const views: object[] = []
    ;(globalThis as { ViewTimeline?: unknown }).ViewTimeline = class {
      constructor(o: object) {
        views.push(o)
      }
    }
    const f = frame()
    view(800, 0)
    const h = hooks(f, artboardPlayer(f, { auto: [], clicks: [] }), {
      auto: [],
      clicks: [],
      scroll: [scroll],
    })
    h.fit(0.5)
    expect(views).toHaveLength(1)
    expect(made[0]!.timeline).toBeTruthy()
    expect(made[0]!.play).toHaveBeenCalled()
    const proxy = document.body.lastElementChild as HTMLElement
    expect(proxy.getAttribute('aria-hidden')).toBe('true')
    expect([proxy.style.top, proxy.style.height]).toEqual(['500px', '400px'])
  })

  it('hover states also show on keyboard focus', () => {
    fine(true)
    const f = frame()
    const lift: Step = { ...scroll, id: 'b', kind: 'emphasis', add: undefined, range: undefined }
    hooks(f, artboardPlayer(f, { auto: [], clicks: [] }), { auto: [], clicks: [], hover: [lift] })
    const b = f.querySelector('[data-el-id="b"]')!
    b.dispatchEvent(new Event('pointerenter'))
    expect(made[0]!.playbackRate).toBe(1)
    b.dispatchEvent(new Event('pointerleave'))
    expect(made[0]!.playbackRate).toBeCloseTo(-2 / 3, 6)
    b.querySelector('a')!.focus()
    expect(made[0]!.playbackRate).toBe(1)
  })
})

// after the others: keyboard events here would change what :focus-visible matches there
describe.each([
  ['artboardHooks', artboardHooks],
  ['HOOKS_SOURCE (serialized)', new Function(`return ${HOOKS_SOURCE}`)() as typeof artboardHooks],
])('%s: the press', (_, hooks) => {
  it('tap-press presses on pointer down and Enter, not on hover (docs/spec/motion.md, 9.12)', () => {
    fine(true)
    const f = frame()
    const press: Step = {
      id: 'b',
      effect: 'tap-press',
      duration: 120,
      delay: 0,
      kind: 'hover',
      kf: [
        { o: 0, scale: 1 },
        { o: 1, scale: 0.97 },
      ],
      ease: 'linear',
    }
    hooks(f, artboardPlayer(f, { auto: [], clicks: [] }), { auto: [], clicks: [], hover: [press] })
    const b = f.querySelector('[data-el-id="b"]')!
    const a = made[0]!
    b.dispatchEvent(new Event('pointerenter'))
    b.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    expect(a.play).not.toHaveBeenCalled()
    b.dispatchEvent(new Event('pointerdown'))
    expect(a.playbackRate).toBe(1)
    expect(a.play).toHaveBeenCalledTimes(1)
    b.dispatchEvent(new Event('pointerup'))
    expect(a.playbackRate).toBeCloseTo(-2 / 3, 6)
    b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(a.playbackRate).toBe(1)
    b.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }))
    expect(a.playbackRate).toBeCloseTo(-2 / 3, 6)
    b.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
    expect(a.playbackRate).toBeCloseTo(-2 / 3, 6)
  })

  it('the hooks press every element of a press group (docs/spec/motion.md, 9.20)', () => {
    fine(true)
    const f = frame()
    const press = (id: string): Step => ({
      id,
      effect: 'tap-press',
      duration: 120,
      delay: 0,
      kind: 'hover',
      kf: [
        { o: 0, scale: 1 },
        { o: 1, scale: 0.97 },
      ],
      ease: 'linear',
      on: ['g', 'b'],
    })
    hooks(f, artboardPlayer(f, { auto: [], clicks: [] }), {
      auto: [],
      clicks: [],
      hover: [press('g'), press('b')],
    })
    const [pill, label] = made as [Stub, Stub]
    for (const id of ['b', 'g']) {
      const n = f.querySelector(`[data-el-id="${id}"]`)!
      n.dispatchEvent(new Event('pointerdown'))
      expect([pill.playbackRate, label.playbackRate], id).toEqual([1, 1])
      n.dispatchEvent(new Event('pointerup'))
      expect(pill.playbackRate, id).toBeCloseTo(-2 / 3, 6)
      expect(label.playbackRate, id).toBeCloseTo(-2 / 3, 6)
    }
    expect(pill.play).toHaveBeenCalledTimes(4)
  })
})

// after the focus tests: pointer events here change what :focus-visible matches there
describe.each([
  ['artboardHooks', artboardHooks],
  ['HOOKS_SOURCE (serialized)', new Function(`return ${HOOKS_SOURCE}`)() as typeof artboardHooks],
])('%s: the stable hit area (docs/spec/motion.md, 9.31)', (_, hooks) => {
  // the module an exported page carries when one of its hovers moves (hit.ts)
  const g = globalThis as { motionHit?: unknown }
  beforeEach(() => {
    g.motionHit = new Function(`${HIT_SOURCE}; return motionHit`)()
  })
  afterEach(() => {
    delete g.motionHit
  })

  /** a card at rest and a hover step on it, `kf` its keyframes */
  const card = (kf: Step['kf'], tag = 'div') => {
    const f = document.createElement('div')
    f.innerHTML = `<${tag} data-el-id="c" href="#x" style="position:absolute;left:40px;top:60px;width:300px;height:200px;transform:rotate(2deg);z-index:3">Card</${tag}>`
    document.body.append(f)
    const step: Step = { ...scroll, id: 'c', kind: 'hover', kf, add: undefined, range: undefined }
    hooks(f, artboardPlayer(f, { auto: [], clicks: [] }), { auto: [], clicks: [], hover: [step] })
    const c = f.querySelector<HTMLElement>('[data-el-id="c"]')!
    return { f, c, hit: f.querySelector<HTMLElement>('[data-hover-hit]') }
  }
  const lift = [
    { o: 0, y: 0, lift: 0 },
    { o: 1, y: -6, lift: 10 },
  ]
  const pointer = (type: string, relatedTarget: EventTarget | null) =>
    new MouseEvent(type, { relatedTarget })

  it("a moving hover is caught on the element's unmoved box (docs/spec/motion.md, 9.31)", () => {
    fine(true)
    const { c, hit } = card(lift)
    expect(hit).not.toBeNull()
    // just under the element, its box at rest
    expect(hit!.nextElementSibling).toBe(c)
    for (const k of ['position', 'left', 'top', 'width', 'height', 'transform', 'zIndex'] as const)
      expect(hit!.style[k]).toBe(c.style[k])
    expect(hit!.getAttribute('aria-hidden')).toBe('true')
  })

  it('the hover holds while the pointer moves from the element to its stand-in', () => {
    fine(true)
    const { c, hit } = card(lift)
    c.dispatchEvent(pointer('pointerenter', document.body))
    expect(made[0]!.playbackRate).toBe(1)
    const play = made[0]!.play as ReturnType<typeof vi.fn>
    const plays = play.mock.calls.length
    // the card lifted off the pointer, which is now over the box at rest
    c.dispatchEvent(pointer('pointerleave', hit))
    hit!.dispatchEvent(pointer('pointerenter', c))
    expect(made[0]!.playbackRate).toBe(1)
    expect(play.mock.calls.length).toBe(plays)
    // and back onto the card
    hit!.dispatchEvent(pointer('pointerleave', c))
    c.dispatchEvent(pointer('pointerenter', hit))
    expect(made[0]!.playbackRate).toBe(1)
    // leaving both ends it
    hit!.dispatchEvent(pointer('pointerleave', document.body))
    expect(made[0]!.playbackRate).toBeCloseTo(-2 / 3, 6)
  })

  it('the module is exported only when a page has a hover that moves', () => {
    const step = (effect: Step['effect'], kf: Step['kf']): Step => ({
      ...scroll,
      effect,
      kind: 'hover',
      kf,
      add: undefined,
      range: undefined,
    })
    expect(hitNeeded({ hover: [step('hover-lift', lift)] })).toBe(true)
    const still = [
      { o: 0, scale: 1 },
      { o: 1, scale: 1 },
    ]
    expect(hitNeeded({ hover: [step('hover-fill', still)] })).toBe(false)
    // a press scales, but on pointer down: it is not a hover
    expect(hitNeeded({ hover: [step('tap-press', [{ o: 1, scale: 0.97 }])] })).toBe(false)
    expect(hitNeeded({})).toBe(false)
  })

  it('a hover that does not move has no stand-in', () => {
    fine(true)
    expect(
      card([
        { o: 0, y: 0, lift: 0 },
        { o: 1, y: 0, lift: 10 },
      ]).hit,
    ).toBeNull()
    expect(
      card([
        { o: 0, opacity: 1 },
        { o: 1, opacity: 0.8 },
      ]).hit,
    ).toBeNull()
    // touch has no hover
    fine(false)
    expect(card(lift).hit).toBeNull()
  })

  it("a click on a link's stand-in follows the link", () => {
    fine(true)
    const { c, hit } = card(lift, 'a')
    const click = vi.fn((e: Event) => e.preventDefault())
    c.addEventListener('click', click)
    expect(hit!.style.cursor).toBe('pointer')
    hit!.click()
    expect(click).toHaveBeenCalledTimes(1)
  })
})

// after the hover tests: pointer events here change what the focus tests see
describe.each([
  ['artboardDrag', artboardDrag],
  [
    'DRAG_SOURCE (serialized)',
    new Function(`${DRAG_SOURCE} return artboardDrag`)() as typeof artboardDrag,
  ],
])('%s: the compare (docs/spec/motion.md, 9.13)', (_, drag) => {
  it('an exported compare can be dragged with the pointer and the keys', () => {
    const f = document.createElement('div')
    f.innerHTML =
      '<div data-el-id="c" data-name="Then and now"><div data-motion-part="handle"></div></div>'
    document.body.append(f)
    const c = f.querySelector<HTMLElement>('[data-el-id="c"]')!
    Object.defineProperty(c, 'offsetWidth', { value: 400 })
    c.getBoundingClientRect = () => ({ left: 100, width: 400 }) as DOMRect
    const compare: Step = {
      id: 'c',
      effect: 'slider-reveal',
      duration: 2400,
      delay: 0,
      drag: true,
      kf: [
        { o: 0, inset: [0, 100, 0, 0] },
        { o: 1, inset: [0, 0, 0, 0] },
      ],
    }
    drag(f, { auto: [compare], clicks: [] })
    expect(c.getAttribute('role')).toBe('slider')
    expect(c.getAttribute('aria-label')).toBe('Then and now')
    // a slider has its value from the start (ARIA: aria-valuenow is required)
    expect(c.getAttribute('aria-valuenow')).toBe('100')
    const pointer = (type: string, x: number) =>
      c.dispatchEvent(Object.assign(new Event(type), { clientX: x, pointerId: 1 }))
    pointer('pointerdown', 200)
    expect(c.style.clipPath).toBe('inset(0 75% 0 0)')
    const handle = c.querySelector<HTMLElement>('[data-motion-part="handle"]')!
    expect(handle.style.translate).toBe('100px 0')
    expect(handle.style.opacity).toBe('1')
    pointer('pointermove', 400)
    expect(c.getAttribute('aria-valuenow')).toBe('75')
    pointer('pointerup', 400)
    pointer('pointermove', 100)
    expect(c.getAttribute('aria-valuenow')).toBe('75')
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
    expect(c.getAttribute('aria-valuenow')).toBe('80')
    // up and down move it too, as on every slider
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }))
    expect(c.getAttribute('aria-valuenow')).toBe('75')
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }))
    expect(c.getAttribute('aria-valuenow')).toBe('80')
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home' }))
    expect(c.style.clipPath).toBe('inset(0 100% 0 0)')
    f.remove()
  })

  it('the drag module is exported only when a page has a compare', () => {
    const step: Step = { id: 'c', effect: 'wipe', duration: 600, delay: 0 }
    expect(dragNeeded({ auto: [step], clicks: [] })).toBe(false)
    expect(dragNeeded({ auto: [], clicks: [[{ ...step, drag: true }]] })).toBe(true)
    // a module of its own, outside the 14 KB runtime
    expect(gzipSync(DRAG_SOURCE).length).toBeLessThan(1024)
  })
})
