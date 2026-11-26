// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A strip's parallax on an exported website's scroll timeline (docs/spec/slides-stage.md, 2.5).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { stageTrack } from '../track'
import { stripScrollCss } from './scroll-css'

const track = stageTrack(
  {
    kind: 'strip',
    theme: 'meadow',
    stops: { b: { ease: 'linear' }, c: { ease: 'ease-in-out' } },
  },
  [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
  { width: 1000, height: 600 },
)

const host = () => {
  document.head.innerHTML = ''
  document.body.innerHTML =
    '<div class="layer"><svg><g data-layer="far"></g></svg><svg><g data-layer="mid"></g></svg><svg><g data-layer="near"></g></svg><svg><g data-layer="front"></g></svg></div>'
  return document.querySelector<HTMLElement>('.layer')!
}

afterEach(() => vi.unstubAllGlobals())

describe('the strip on a scroll timeline', () => {
  it("a strip's parallax layers and ground follow the scroll by CSS where the browser has scroll timelines", () => {
    vi.stubGlobal('CSS', { supports: (q: string) => q === 'animation-timeline: scroll()' })
    const el = host()
    expect(stripScrollCss(el, track, [0, 500, 2000], 2000, false)).toBe(true)
    const css = document.head.querySelector('style[data-stage-scroll]')!.textContent!
    const scope = `.${[...el.classList].find((c) => c.startsWith('gs-scroll'))}`
    // each layer animated on the page's own scroll
    expect(css).toContain(
      `${scope} [data-layer="near"]{animation:${scope.slice(1)}-near auto linear both;animation-timeline:scroll(root block)}`,
    )
    // a keyframe at each section's offset: the layer where the camera rests on that stop,
    // the arriving stop's ease between two
    const near = css.slice(css.indexOf(`@keyframes ${scope.slice(1)}-near`))
    expect(near).toContain('0%{transform:translateX(0px);animation-timing-function:linear}')
    expect(near).toContain(
      '25%{transform:translateX(-1000px);animation-timing-function:cubic-bezier(0.42,0,0.58,1)}',
    )
    expect(near).toContain('100%{transform:translateX(-2000px)')
    const far = css.slice(css.indexOf(`@keyframes ${scope.slice(1)}-far`))
    expect(far).toContain('25%{transform:translateX(-150px)')
    // the light mode: the far layer stands
    stripScrollCss(el, track, [0, 500, 2000], 2000, true)
    expect(document.head.querySelector('style[data-stage-scroll]')!.textContent).not.toContain(
      `${scope.slice(1)}-far`,
    )
    // measured again (a resize): the same rules, rewritten, not added
    stripScrollCss(el, track, [0, 1000, 2000], 2000, false)
    expect(document.head.querySelectorAll('style[data-stage-scroll]')).toHaveLength(1)
    expect(document.head.querySelector('style[data-stage-scroll]')!.textContent).toContain('50%{')
  })

  it('without scroll timelines the runtime moves every layer itself', () => {
    vi.stubGlobal('CSS', { supports: () => false })
    const el = host()
    expect(stripScrollCss(el, track, [0, 500, 2000], 2000, false)).toBe(false)
    expect(document.head.querySelector('style[data-stage-scroll]')).toBeNull()
    expect(el.className).toBe('layer')
  })
})
