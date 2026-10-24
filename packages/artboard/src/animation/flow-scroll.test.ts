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

function setup(steps: object[]) {
  document.body.innerHTML =
    '<div id="inner"><div class="al-page"><section data-al-y="0"><div data-el-id="x"></div></section></div></div>'
  const inner = document.getElementById('inner')!
  const anim = { currentTime: 0 as number | null }
  const player = { animations: () => [anim] } as unknown as Player
  artboardFlowScroll(inner, player, { scrub: steps } as unknown as Timeline)
  return { anim, page: inner.querySelector<HTMLElement>('.al-page')! }
}

describe('scroll motion on a CSS-laid-out page', () => {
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
