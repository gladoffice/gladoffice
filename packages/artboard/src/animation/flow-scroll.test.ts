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
    document.body.innerHTML =
      '<div id="inner"><div class="al-page"><section data-al-y="0"></section><section data-al-y="900"></section>' +
      '<div data-el-id="cut" data-al-y="1000"></div></div></div>'
    const inner = document.getElementById('inner')!
    const anim = { currentTime: 0 as number | null }
    const player = { animations: () => [anim] } as unknown as Player
    const [, sec] = inner.querySelectorAll('section')
    // the section: 600 px tall, its top 300 px into the 768 px viewport (jsdom's)
    sec!.getBoundingClientRect = () => ({ top: 300, height: 600 }) as DOMRect
    inner.querySelector<HTMLElement>('[data-el-id="cut"]')!.getBoundingClientRect = () =>
      ({ top: 400, height: 100 }) as DOMRect
    artboardFlowScroll(inner, player, {
      scroll: [
        { id: 'cut', effect: 'scroll-parallax', duration: 1000, range: { top: 900, height: 600 } },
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
        { id: 'cut', effect: 'scroll-parallax', duration: 1000, range: { top: 1000, height: 800 } },
      ],
    } as unknown as Timeline)
    // progress 0, halved about the middle (no fine pointer here): 0.25 of the run
    expect(anims.pic.currentTime).toBe(250)
    expect(anims.cut.currentTime).toBe(250)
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

  it('changes the page’s colour on a phone too', () => {
    width = 390
    const { page } = setup([{ id: 'x', duration: 1000, color: 'rgb(0, 0, 0)', w: [0, 0, 0, 0] }])
    expect(page.style.backgroundColor).toBe('rgb(0, 0, 0)')
  })
})
