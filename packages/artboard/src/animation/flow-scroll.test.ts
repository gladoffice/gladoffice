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

  it('page instruments interpolate their live content anchors', () => {
    const { page } = setup(
      [
        {
          id: 'x',
          duration: 1000,
          count: { number: '100', frames: ['0', '50', '100'], over: 'page' },
          anchors: [
            ['a', 0],
            ['b', 1],
          ],
          w: [0, 0, 9000, -1],
        },
      ],
      '100<i data-el-id="a"></i><i data-el-id="b"></i>',
      true,
    )
    for (const [id, y] of [
      ['a', -50],
      ['b', 50],
    ] as const) {
      const el = page.querySelector<HTMLElement>(`[data-el-id="${id}"]`)!
      el.getBoundingClientRect = () => ({ top: innerHeight * 0.55 + y, height: 0 }) as DOMRect
    }
    width = 390
    window.dispatchEvent(new Event('resize'))
    expect(page.querySelector('[data-el-id="x"]')!.textContent).toBe('50')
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
