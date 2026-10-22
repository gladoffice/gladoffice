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
function run(html: string, size?: { width: number; height: number; scroll: number }) {
  const started: { target: Element; cancelled: boolean }[] = []
  const dom = new JSDOM(html, {
    url: 'http://localhost/',
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(window) {
      window.Element.prototype.animate = function (this: Element) {
        const rec = { target: this, cancelled: false }
        started.push(rec)
        return {
          cancel: () => (rec.cancelled = true),
          pause() {},
          play() {},
          finish() {},
          effect: null,
        } as unknown as Animation
      }
      if (size) {
        const root = window.HTMLHtmlElement.prototype
        Object.defineProperty(root, 'clientWidth', { get: () => size.width })
        Object.defineProperty(root, 'scrollHeight', { get: () => size.height })
        Object.defineProperty(window, 'innerHeight', { get: () => 800 })
        Object.defineProperty(window, 'scrollY', { get: () => size.scroll })
      }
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
})
