// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Player } from './player'
import type { Timeline } from './timeline'
import { artboardFlowScroll } from './flow-scroll'

/** a viewport `width` px wide for `matchMedia('(max-width:Npx)')` */
let width = 1440
vi.stubGlobal('matchMedia', (q: string) => {
  const m = /max-width:([\d.]+)px/.exec(q)
  return { matches: m ? width <= parseFloat(m[1]!) : false }
})
afterEach(() => {
  document.body.innerHTML = ''
  width = 1440
})

function setup(steps: object[], text = '', fixed = false) {
  document.body.innerHTML = `<div id="inner"><div class="al-page"><section data-al-y="0" style="${fixed ? 'position:fixed' : ''}"><div data-el-id="x">${text}</div></section></div></div>`
  const inner = document.getElementById('inner')!
  const anim = { currentTime: 0 as number | null }
  const player = { animations: () => [anim] } as unknown as Player
  artboardFlowScroll(inner, player, { scrub: steps } as unknown as Timeline)
  return { anim, page: inner.querySelector<HTMLElement>('.al-page')! }
}

describe('scroll motion on a CSS-laid-out page', () => {
  it('a parallax on an element placed on the page itself follows the section it was measured against', () => {
    // a decoration shares the section's top: the step names its section
    document.body.innerHTML =
      '<div id="inner"><div class="al-page"><section data-al-y="0"></section>' +
      '<div data-el-id="deco" data-al-y="900"></div><section data-el-id="s" data-al-y="900"></section>' +
      '<div data-el-id="cut" data-al-y="1000"></div></div></div>'
    const inner = document.getElementById('inner')!
    const anim = { currentTime: 0 as number | null }
    const player = { animations: () => [anim] } as unknown as Player
    const box = (id: string, r: object) =>
      (inner.querySelector<HTMLElement>(`[data-el-id="${id}"]`)!.getBoundingClientRect = () =>
        r as DOMRect)
    // the section: 600 px tall, its top 300 px into the 768 px viewport (jsdom's)
    box('s', { top: 300, height: 600 })
    box('deco', { top: 300, height: 80 })
    box('cut', { top: 400, height: 100 })
    artboardFlowScroll(inner, player, {
      scroll: [
        {
          id: 'cut',
          effect: 'scroll-parallax',
          duration: 1000,
          range: { top: 900, height: 600 },
          sec: 's',
        },
      ],
    } as unknown as Timeline)
    // progress over the section's passage, not the element's own: (768 − 300) / (768 + 600),
    // halved about the middle (no fine pointer here: touch, half the move)
    const p = (innerHeight - 300) / (innerHeight + 600)
    expect(anim.currentTime).toBeCloseTo((0.5 + (p - 0.5) * 0.5) * 1000, 6)
  })

  it('a parallax picture in a section inside the main landmark follows its section', () => {
    // the semantic export wraps the bands in <main class="gl-main">, which has no box
    document.body.innerHTML =
      '<div id="inner"><div class="al-page"><main class="gl-main" style="display:contents">' +
      '<div data-el-id="sec" data-al-y="1000"><div class="al-in"><div data-el-id="pic"></div></div></div>' +
      '<div data-el-id="cut" data-al-y="1800"></div></main></div></div>'
    const inner = document.getElementById('inner')!
    const anims = {
      pic: { currentTime: 0 as number | null },
      cut: { currentTime: 0 as number | null },
    }
    const player = {
      animations: (s: { id: 'pic' | 'cut' }) => [anims[s.id]],
    } as unknown as Player
    const sec = inner.querySelector<HTMLElement>('[data-el-id="sec"]')!
    // the section's top at the viewport's bottom: its passage has not started
    sec.getBoundingClientRect = () => ({ top: innerHeight, height: 800 }) as DOMRect
    inner.querySelector<HTMLElement>('main')!.getBoundingClientRect = () =>
      ({ top: 0, height: 0 }) as DOMRect
    artboardFlowScroll(inner, player, {
      scroll: [
        { id: 'pic', effect: 'scroll-parallax', duration: 1000, range: { top: 1000, height: 800 } },
        // placed on the page, measured against the section
        {
          id: 'cut',
          effect: 'scroll-parallax',
          duration: 1000,
          range: { top: 1000, height: 800 },
          sec: 'sec',
        },
      ],
    } as unknown as Timeline)
    // progress 0, halved about the middle (no fine pointer here): 0.25 of the run
    expect(anims.pic.currentTime).toBe(250)
    expect(anims.cut.currentTime).toBe(250)
  })

  it('a section scrub inside the main landmark follows its section’s live top', () => {
    document.body.innerHTML =
      '<div id="inner"><div class="al-page"><main class="gl-main" style="display:contents">' +
      '<div data-el-id="sec" data-al-y="1000"><div class="al-in"><div data-el-id="pic"></div></div></div>' +
      '<div data-el-id="cut" data-al-y="1100"></div></main></div></div>'
    const inner = document.getElementById('inner')!
    const anims = {
      pic: { currentTime: 0 as number | null },
      cut: { currentTime: 0 as number | null },
    }
    const player = {
      animations: (s: { id: 'pic' | 'cut' }) => [anims[s.id]],
    } as unknown as Player
    const at = (id: string) => inner.querySelector<HTMLElement>(`[data-el-id="${id}"]`)!
    let top = innerHeight / 2
    at('sec').getBoundingClientRect = () => ({ top, height: 800 }) as DOMRect
    inner.querySelector('main')!.getBoundingClientRect = () => ({ top: 0, height: 0 }) as DOMRect
    // wrapping text above pushed the section 400 px down; the page-placed picture stayed
    at('cut').getBoundingClientRect = () => ({ top: top - 300, height: 300 }) as DOMRect
    // the window: from the section's top at the viewport's bottom to its top at the viewport's top
    const w = [1000, -1, 1000, 0]
    artboardFlowScroll(inner, player, {
      scrub: [
        { id: 'pic', effect: 'scroll-scrub', duration: 1000, kf: [{}], w },
        { id: 'cut', effect: 'scroll-scrub', duration: 1000, kf: [{}], w, sec: 'sec' },
      ],
    } as unknown as Timeline)
    // the section's top half way up the viewport: half way through the window
    expect(anims.pic.currentTime).toBe(500)
    expect(anims.cut.currentTime).toBe(500)
    // scrolled back: the section's top at the viewport's bottom
    top = innerHeight
    window.dispatchEvent(new Event('resize'))
    expect(anims.pic.currentTime).toBe(0)
    expect(anims.cut.currentTime).toBe(0)
  })

  /** a page-placed fade `cut` measured against section `s`, its window [400, 0, 400, 1] */
  function pagePlaced(html: string, boxes: Record<string, object>, sec = 's') {
    document.body.innerHTML = `<div id="inner"><div class="al-page">${html}</div></div>`
    const inner = document.getElementById('inner')!
    for (const n of inner.querySelectorAll<HTMLElement>('[data-el-id],.al-pin'))
      n.getBoundingClientRect = () =>
        (boxes[n.getAttribute('data-el-id') ?? 'pin'] ?? { top: 0, height: 0 }) as DOMRect
    const anims: Record<string, { currentTime: number | null }> = {}
    const player = {
      animations: (s: { id: string }) => [(anims[s.id] = { currentTime: 0 })],
    } as unknown as Player
    const fade = { effect: 'scroll-fade', duration: 1000, kf: [{}], w: [400, 0, 400, 1] }
    artboardFlowScroll(inner, player, {
      scrub: [
        { ...fade, id: 'other' },
        { ...fade, id: 'cut', sec },
      ],
    } as unknown as Timeline)
    return anims
  }

  it('a section id with a quote finds its section and stops no other effect', () => {
    const anims = pagePlaced(
      '<div data-el-id="other" data-al-y="0"></div><div data-el-id="hero&quot;wide" data-al-y="400"></div>' +
        '<div data-el-id="cut" data-al-y="900"></div>',
      // the section 100 px above the viewport's top: 100 px into its window
      { 'hero"wide': { top: -100, height: 600 }, other: { top: 300, height: 100 } },
      'hero"wide',
    )
    expect(anims.cut!.currentTime).toBeCloseTo((100 / innerHeight) * 1000, 6)
    expect(anims.other!.currentTime).toBe(0)
  })

  it('a fixed decoration times its section scrub by its section, not by page scroll', () => {
    // wrapping text above moved the section from 400 to 700; the page is scrolled 500 px,
    // past the designed start of the window but not yet past the section's live top
    const anims = pagePlaced(
      '<div data-el-id="s" data-al-y="400"></div><div data-el-id="cut" data-al-y="0" style="position:fixed"></div>',
      { s: { top: 200, height: 600 } },
    )
    document.querySelector<HTMLElement>('.al-page')!.getBoundingClientRect = () =>
      ({ top: -500, height: 3000 }) as DOMRect
    window.dispatchEvent(new Event('resize'))
    expect(anims.cut!.currentTime).toBe(0)
  })

  it('a page-placed fade on a pinned section starts below the section’s top margin', () => {
    // the pin wrapper 100 px above the viewport's top; its section 200 px lower, at +100
    const anims = pagePlaced(
      '<div class="al-pin" data-pin="0" data-al-y="400"><div data-el-id="s" data-al-y="400" style="margin-top:200px"></div></div>' +
        '<div data-el-id="cut" data-al-y="1200"></div>',
      { pin: { top: -100, height: 2000 }, s: { top: 0, height: 600 } },
    )
    expect(anims.cut!.currentTime).toBe(0)
  })

  it('page counts reach their final value at the end of the live CSS page', () => {
    const { page } = setup(
      [
        {
          id: 'x',
          duration: 1000,
          count: { number: '100', frames: ['0', '50', '100'], over: 'page' },
          w: [0, 0, 9000, -1],
        },
      ],
      '<b>100</b> m',
      true,
    )
    page.getBoundingClientRect = () => ({ top: -50, height: innerHeight + 100 }) as DOMRect
    window.dispatchEvent(new Event('resize'))
    expect(page.textContent).toBe('50 m')
    page.getBoundingClientRect = () => ({ top: -50, height: innerHeight + 50 }) as DOMRect
    window.dispatchEvent(new Event('resize'))
    expect(page.textContent).toBe('100 m')
  })
  it('fixed HUD counts follow page scroll and return to the final reading below desktop', () => {
    const { page } = setup(
      [
        {
          id: 'x',
          duration: 1000,
          count: { number: '100', frames: ['0', '50', '100'] },
          w: [0, 0, 100, 0],
        },
      ],
      'DEPTH <b>100</b> m',
      true,
    )
    const label = page.querySelector('[data-el-id="x"]')!
    expect(label.textContent).toBe('DEPTH 0 m')
    page.getBoundingClientRect = () => ({ top: -50 }) as DOMRect
    window.dispatchEvent(new Event('resize'))
    expect(label.textContent).toBe('DEPTH 50 m')
    expect(label.querySelector('b')?.textContent).toBe('50')
    width = 390
    window.dispatchEvent(new Event('resize'))
    expect(label.textContent).toBe('DEPTH 100 m')
    width = 1440
    page.getBoundingClientRect = () => ({ top: 0 }) as DOMRect
    window.dispatchEvent(new Event('resize'))
    expect(label.textContent).toBe('DEPTH 0 m')
  })
  it('page scrubs use the live CSS page range', () => {
    const { page, anim } = setup(
      [{ id: 'x', duration: 1000, kf: [{}], over: 'page', w: [0, 0, 9000, -1] }],
      '',
      true,
    )
    page.getBoundingClientRect = () => ({ top: -50, height: innerHeight + 100 }) as DOMRect
    window.dispatchEvent(new Event('resize'))
    expect(anim.currentTime).toBe(500)
    page.getBoundingClientRect = () => ({ top: -100, height: innerHeight + 100 }) as DOMRect
    window.dispatchEvent(new Event('resize'))
    expect(anim.currentTime).toBe(1000)
    width = 768
    page.getBoundingClientRect = () => ({ top: -50, height: innerHeight + 100 }) as DOMRect
    window.dispatchEvent(new Event('resize'))
    expect(anim.currentTime).toBe(500)
  })

  it('follows the breakpoint when the window is resized', () => {
    width = 390
    const { anim } = setup([{ id: 'x', duration: 1000, kf: [{}], w: [0, 0, 100, 0] }])
    // below desktop a scrub rests at its end
    expect(anim.currentTime).toBe(1000)
    width = 1440
    window.dispatchEvent(new Event('resize'))
    // on desktop it is driven by the scroll again: at the top, its start
    expect(anim.currentTime).toBe(0)
    width = 390
    window.dispatchEvent(new Event('resize'))
    expect(anim.currentTime).toBe(1000)
  })

  it.each(['scroll-fade', 'sticky-stack', 'h-scroll'])(
    'below desktop %s rests at its start, as designed',
    (effect) => {
      width = 390
      const { anim } = setup([{ id: 'x', effect, duration: 1000, kf: [{}], w: [0, 0, 0, 0] }])
      expect(anim.currentTime).toBe(0)
      width = 1440
      window.dispatchEvent(new Event('resize'))
      expect(anim.currentTime).toBe(1000)
    },
  )

  it('changes the page’s colour on a phone too', () => {
    width = 390
    const { page } = setup([{ id: 'x', duration: 1000, color: 'rgb(0, 0, 0)', w: [0, 0, 0, 0] }])
    expect(page.style.backgroundColor).toBe('rgb(0, 0, 0)')
  })
})
