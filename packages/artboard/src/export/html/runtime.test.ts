// SPDX-License-Identifier: Apache-2.0
// The exported runtimes run (motion code review, 2026-10-22): a deck and a website page
// played in jsdom with a stand-in for Web Animations.
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import type { Step, Timeline } from '../../animation/timeline'
import { deckHtml, pageHtml } from './shells'
import type { RevealItem } from '../../animation/reveal'

/** a page's window in jsdom (the package has no types of its own here) */
type PageWindow = Window &
  typeof globalThis & {
    HTMLHtmlElement: typeof HTMLHtmlElement
    KeyboardEvent: typeof KeyboardEvent
  }
const { JSDOM } = createRequire(import.meta.url)('jsdom') as {
  JSDOM: new (
    html: string,
    options: {
      url?: string
      runScripts?: string
      pretendToBeVisual?: boolean
      beforeParse?: (window: PageWindow) => void
    },
  ) => { window: PageWindow }
}

const HEAD = { title: 'T', lang: 'en', dir: 'ltr' as const, fonts: false, css: '' }
const fade = (id: string, over: Partial<Step> = {}): Step => ({
  id,
  effect: 'fade',
  duration: 400,
  delay: 0,
  kind: 'entrance',
  kf: [
    { o: 0, opacity: 0 },
    { o: 1, opacity: 1 },
  ],
  ease: 'linear',
  ...over,
})

/** a page in jsdom; every animation it starts is recorded with whether it was cancelled */
function run(
  html: string,
  size?: { width: number; height: number; scroll: number },
  setup?: (window: PageWindow) => void,
  url = 'http://localhost/',
) {
  const started: {
    target: Element
    cancelled: boolean
    composite?: string
    infinite?: boolean
    paused?: boolean
  }[] = []
  const dom = new JSDOM(html, {
    url,
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(window) {
      window.Element.prototype.animate = function (
        this: Element,
        _kf: unknown,
        o?: KeyframeAnimationOptions,
      ) {
        const rec = {
          target: this,
          cancelled: false,
          composite: o?.composite,
          infinite: o?.iterations === Infinity,
          paused: false,
        }
        started.push(rec)
        return {
          cancel: () => (rec.cancelled = true),
          pause: () => (rec.paused = true),
          play: () => (rec.paused = false),
          effect: { getTiming: () => ({ iterations: o?.iterations }) },
          finish() {},
        } as unknown as Animation
      }
      // the animations on the page, as the pause toggle reads them
      window.document.getAnimations = () =>
        started
          .filter((r) => !r.cancelled)
          .map(
            (r) =>
              ({
                effect: { getTiming: () => ({ iterations: r.infinite ? Infinity : 1 }) },
                pause: () => (r.paused = true),
                play: () => (r.paused = false),
              }) as unknown as Animation,
          )
      if (size) {
        const root = window.HTMLHtmlElement.prototype
        Object.defineProperty(root, 'clientWidth', { get: () => size.width })
        Object.defineProperty(root, 'scrollHeight', { get: () => size.height })
        Object.defineProperty(window, 'innerHeight', { get: () => 800 })
        Object.defineProperty(window, 'scrollY', { get: () => size.scroll })
      }
      setup?.(window)
    },
  })
  return { window: dom.window, started }
}
const key = (w: PageWindow, k: string) =>
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true }))

describe('the exported deck', () => {
  const deck = (timelines: Timeline[]) =>
    deckHtml({
      ...HEAD,
      width: 800,
      slides: timelines.map((_, i) => ({
        markup: `<div data-el-id="e${i}" style="position:absolute;left:0;top:0">x</div>`,
        height: 600,
        transition: 'artboard-tr-fade 500ms linear both',
      })),
      timelines,
    })

  it('leaving a slide stops its player: nothing of it keeps playing', () => {
    const loop = fade('e0', { kind: 'loop', duration: 1000 })
    const { window, started } = run(
      deck([
        { auto: [fade('e0')], clicks: [], loops: [loop] },
        { auto: [fade('e1')], clicks: [] },
      ]),
    )
    const first = started.filter((a) => a.target.getAttribute('data-el-id') === 'e0')
    expect(first.length).toBeGreaterThan(0)
    key(window, 'ArrowRight')
    expect(first.every((a) => a.cancelled)).toBe(true)
  })

  it('going back does not replay the forward transition', () => {
    const { window } = run(
      deck([
        { auto: [], clicks: [] },
        { auto: [], clicks: [] },
      ]),
    )
    const slides = window.document.querySelectorAll<HTMLElement>('.artboard-slide')
    expect(slides[0]!.style.animation).toContain('artboard-tr-fade')
    key(window, 'ArrowRight')
    key(window, 'ArrowLeft')
    expect(slides[0]!.style.animation).not.toContain('artboard-tr-fade')
  })
})

describe('the exported website', () => {
  it('scrolled to the end, elements low on the page reveal too', async () => {
    const timeline: Timeline = { auto: [fade('low')], clicks: [] }
    const reveal: RevealItem[] = [
      { steps: [fade('low')], top: 1950, bottom: 1990, section: 0, at: 0 },
    ]
    const html = pageHtml({
      ...HEAD,
      mode: 'site',
      width: 1000,
      height: 2000,
      markup: '<div data-el-id="low" style="position:absolute;top:1950px">x</div>',
      timeline,
      reveal,
    })
    // the page is 2000 px tall in an 800 px window, scrolled to its end (1200)
    const { window, started } = run(html, { width: 1000, height: 2000, scroll: 1200 })
    await new Promise((done) => window.setTimeout(done, 50))
    expect(started.some((a) => a.target.getAttribute('data-el-id') === 'low')).toBe(true)
  })

  it('everything in the first viewport plays on load, also below the reveal line', async () => {
    const steps = [fade('fold'), fade('under')]
    const html = pageHtml({
      ...HEAD,
      mode: 'site',
      width: 1000,
      height: 3000,
      markup:
        '<div data-el-id="fold" style="position:absolute;top:720px">x</div>' +
        '<div data-el-id="under" style="position:absolute;top:900px">y</div>',
      timeline: { auto: steps, clicks: [] },
      reveal: [
        { steps: [steps[0]!], top: 720, bottom: 780, section: 0, at: 0 },
        { steps: [steps[1]!], top: 900, bottom: 960, section: 1, at: 0 },
      ],
    })
    // an 800 px window at the top of the page: 720 is past its 85 % line (680)
    const { window, started } = run(html, { width: 1000, height: 3000, scroll: 0 })
    await new Promise((done) => window.setTimeout(done, 50))
    const played = (id: string) => started.some((a) => a.target.getAttribute('data-el-id') === id)
    expect(played('fold')).toBe(true)
    // below the viewport it waits for the scroll
    expect(played('under')).toBe(false)
  })

  it('an in-page link to a section below a pin goes where the pin places it', async () => {
    const html = pageHtml({
      ...HEAD,
      mode: 'site',
      width: 1000,
      height: 3000,
      markup:
        '<div data-artboard-page style="height:3000px">' +
        '<a data-el-id="nav" href="#s-after" style="position:absolute;top:0px">Go</a>' +
        '<div data-el-id="stage" style="position:absolute;top:900px">s</div>' +
        '<div data-el-id="after" id="s-after" style="position:absolute;top:2000px">a</div></div>',
      timeline: {
        auto: [],
        clicks: [],
        pins: [{ id: 'stage', top: 900, height: 900, d: 0, dv: 2, below: ['after'] }],
      },
      reveal: [],
    })
    const went: number[] = []
    const { window } = run(html, { width: 1000, height: 4600, scroll: 0 }, (w) => {
      w.scrollTo = ((o: ScrollToOptions) => went.push(o.top!)) as typeof w.scrollTo
      // jsdom lays nothing out: a box's top is its own `top` (the page starts at 0)
      w.Element.prototype.getBoundingClientRect = function (this: HTMLElement) {
        return { top: parseFloat(this.style?.top) || 0 } as DOMRect
      }
    })
    await new Promise((done) => window.setTimeout(done, 20))
    window.document.querySelector<HTMLElement>('a[data-el-id="nav"]')!.click()
    // 2000 as designed, below a pin of two 800 px viewports
    expect(went).toEqual([3600])
  })
})

describe('the exported website, second review pass', () => {
  it("a picture's parallax is re-stacked over its entrance, adding to it", async () => {
    const parallax: Step = {
      id: 'pic',
      effect: 'scroll-parallax',
      duration: 1000,
      delay: 0,
      kind: 'scroll',
      add: true,
      range: { top: 0, height: 1000 },
      kf: [
        { o: 0, y: 30 },
        { o: 1, y: -30 },
      ],
    }
    const rise = fade('pic', {
      kf: [
        { o: 0, opacity: 0, y: 24 },
        { o: 1, opacity: 1, y: 0 },
      ],
    })
    const html = pageHtml({
      ...HEAD,
      mode: 'site',
      width: 1000,
      height: 2000,
      markup: '<div data-el-id="pic" style="position:absolute;top:100px">x</div>',
      timeline: { auto: [rise], clicks: [], scroll: [parallax] },
      reveal: [{ steps: [rise], top: 100, bottom: 600, section: 0, at: 0 }],
    })
    const { window, started } = run(html, { width: 1000, height: 2000, scroll: 0 })
    await new Promise((done) => window.setTimeout(done, 50))
    const live = started.filter(
      (a) => a.target.getAttribute('data-el-id') === 'pic' && !a.cancelled,
    )
    // the last live animation on the picture is the parallax, added on top
    expect(live.length).toBeGreaterThan(1)
    expect(live.at(-1)!.composite).toBe('add')
  })
})

describe('the pause toggle', () => {
  const loop = (id: string) => fade(id, { kind: 'loop', duration: 1000 })

  it('an exported deck with loops has one', () => {
    const html = deckHtml({
      ...HEAD,
      width: 800,
      slides: [{ markup: '<div data-el-id="e0">x</div>', height: 600 }],
      timelines: [{ auto: [], clicks: [], loops: [loop('e0')] }],
      pause: 'Pause',
    })
    const { window } = run(html)
    expect(window.document.querySelector('.artboard-pause')).not.toBeNull()
  })

  it('a loop that starts while paused waits too', () => {
    // paused on the first slide; the second slide's loop starts when it is shown
    const html = deckHtml({
      ...HEAD,
      width: 800,
      slides: [0, 1].map((i) => ({ markup: `<div data-el-id="e${i}">x</div>`, height: 600 })),
      timelines: [
        { auto: [], clicks: [], loops: [loop('e0')] },
        { auto: [], clicks: [], loops: [loop('e1')] },
      ],
      pause: 'Pause',
    })
    const { window, started } = run(html)
    window.document.querySelector<HTMLButtonElement>('.artboard-pause')!.click()
    key(window, 'ArrowRight')
    const second = started.filter(
      (r) => r.infinite && !r.cancelled && r.target.getAttribute('data-el-id') === 'e1',
    )
    expect(second.length).toBeGreaterThan(0)
    expect(second.every((r) => r.paused)).toBe(true)
  })
})

describe('the exported app screen (review)', () => {
  it('a malformed query does not stop the screen from playing', () => {
    const html = pageHtml({
      ...HEAD,
      mode: 'app',
      width: 400,
      height: 800,
      markup: '<div data-el-id="e" style="position:absolute;top:0">x</div>',
      timeline: { auto: [fade('e')], clicks: [] },
    })
    const { started } = run(html, undefined, undefined, 'http://localhost/?q=%E0%A4%A&tr=fade&ms=300')
    expect(started.some((a) => a.target.getAttribute('data-el-id') === 'e')).toBe(true)
  })
})
