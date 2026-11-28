// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A strip's parallax on an exported website's scroll timeline (docs/spec/fly-through.md, 2.5).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flyThroughTrack } from '../track'
import { layersScrollCss, stripScrollCss } from './scroll-css'
import { bindLayers } from '../layers/dom'
import type { Mat } from '../layers/place'

const track = flyThroughTrack(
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
    const css = document.head.querySelector('style[data-fly-through-scroll]')!.textContent!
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
    expect(
      document.head.querySelector('style[data-fly-through-scroll]')!.textContent,
    ).not.toContain(`${scope.slice(1)}-far`)
    // measured again (a resize): the same rules, rewritten, not added
    stripScrollCss(el, track, [0, 1000, 2000], 2000, false)
    expect(document.head.querySelectorAll('style[data-fly-through-scroll]')).toHaveLength(1)
    expect(document.head.querySelector('style[data-fly-through-scroll]')!.textContent).toContain(
      '50%{',
    )
  })

  it('layers ride the scroll timeline in an exported website', () => {
    vi.stubGlobal('CSS', { supports: (q: string) => q === 'animation-timeline: scroll()' })
    document.head.innerHTML = ''
    document.body.innerHTML =
      '<div class="layer"><svg><g data-back-layer="0"></g><g data-back-layer="1"></g></svg></div>'
    const el = document.querySelector<HTMLElement>('.layer')!
    const placed = [0, 1].map((index) => ({
      index,
      layer: {},
      depth: index * 0.5,
      front: false,
      pieces: [],
    }))
    // the layer's matrix follows t: here 100 px a stop for the second
    bindLayers(el, placed, (p, t): Mat => [1, 0, 0, 1, -100 * t * p.index, 0])
    expect(layersScrollCss(el, track, [0, 500, 2000], 2000)).toBe(true)
    const css = document.head.querySelector('style[data-fly-through-scroll]')!.textContent!
    const scope = [...el.classList].find((c) => c.startsWith('gs-scroll'))!
    expect(css).toContain(
      `.${scope} [data-back-layer="1"]{animation:${scope}-l1 auto linear both;animation-timeline:scroll(root block)}`,
    )
    const second = css.slice(css.indexOf(`@keyframes ${scope}-l1`))
    // a keyframe at each section's offset, the layer's matrix at that stop
    expect(second).toContain('25%{transform:matrix(1,0,0,1,-100,0)}')
    expect(second).toContain('100%{transform:matrix(1,0,0,1,-200,0)}')
    // seven between two sections, on the arriving stop's ease (linear into the second)
    expect(second).toContain('3.125%{transform:matrix(1,0,0,1,-12.5,0)}')
    // without layers nothing is written and the runtime draws
    const none = document.createElement('div')
    expect(layersScrollCss(none, track, [0, 500, 2000], 2000)).toBe(false)
  })

  it('without scroll timelines the runtime moves every layer itself', () => {
    vi.stubGlobal('CSS', { supports: () => false })
    const el = host()
    expect(stripScrollCss(el, track, [0, 500, 2000], 2000, false)).toBe(false)
    expect(document.head.querySelector('style[data-fly-through-scroll]')).toBeNull()
    expect(el.className).toBe('layer')
  })
})
