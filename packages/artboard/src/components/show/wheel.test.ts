// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The mouse wheel in a slide show (docs/spec/editors/design-slide-tools.md, Slide show tools,
// Mouse wheel): one step per wheel gesture.
import { describe, expect, it } from 'vitest'
import { ShowWheel } from './wheel'

type Wheel = Parameters<ShowWheel['step']>[0]
/** a wheel event `at` ms into the test (the show's clock is the test's `now`) */
let now = 0
const wheel = (at: number, deltaY: number, more: Partial<Wheel> = {}): Wheel => {
  now = at
  return { deltaX: 0, deltaY, deltaMode: 0, ctrlKey: false, metaKey: false, target: null, ...more }
}
const showWheel = () => new ShowWheel(() => now)

/** a scrolling page: its content is `height` px high in a 100 px window, scrolled to `top` */
function scroller(height: number, top: number) {
  const root = document.createElement('div')
  root.style.overflowY = 'auto'
  const inner = document.createElement('p')
  root.append(inner)
  document.body.append(root)
  for (const [prop, value] of [
    ['clientHeight', 100],
    ['scrollHeight', height],
    ['scrollTop', top],
  ] as const)
    Object.defineProperty(root, prop, { value, configurable: true })
  return { root, inner }
}

describe('the wheel pages a show one step per gesture', () => {
  it('a wheel gesture steps once and is ignored until the wheel has been quiet', () => {
    const w = showWheel()
    const body = document.body
    expect(w.step(wheel(0, 100), body)).toBe('next')
    // a fast spin or a trackpad's tail: more events, never 250 ms apart
    for (let at = 20; at <= 1000; at += 20) expect(w.step(wheel(at, 100), body)).toBeNull()
    // quiet for 250 ms, then the next gesture steps again
    expect(w.step(wheel(1260, 100), body)).toBe('next')
    expect(w.step(wheel(1270, 100), body)).toBeNull()
  })

  it('small deltas add up to the threshold and then step once', () => {
    const w = showWheel()
    const steps = []
    for (let at = 0; at < 400; at += 10) steps.push(w.step(wheel(at, 6), document.body))
    expect(steps.filter(Boolean)).toEqual(['next'])
    // the sum stops at the 7th event (6 px each, 40 px): not before
    expect(steps.indexOf('next')).toBe(6)
  })

  it('a slow wheel does not add up across a quiet pause', () => {
    const w = showWheel()
    expect(w.step(wheel(0, 30), document.body)).toBeNull()
    expect(w.step(wheel(300, 30), document.body)).toBeNull()
    expect(w.step(wheel(600, 30), document.body)).toBeNull()
  })

  it('wheel up steps back, and turning the wheel restarts the sum', () => {
    const w = showWheel()
    expect(w.step(wheel(0, -100), document.body)).toBe('previous')
    const v = showWheel()
    expect(v.step(wheel(0, 30), document.body)).toBeNull()
    expect(v.step(wheel(10, -30), document.body)).toBeNull()
    expect(v.step(wheel(20, -30), document.body)).toBe('previous')
  })

  it('a line or page delta counts as pixels', () => {
    expect(showWheel().step(wheel(0, 3, { deltaMode: 1 }), document.body)).toBe('next')
    expect(showWheel().step(wheel(0, -1, { deltaMode: 2 }), document.body)).toBe('previous')
  })

  it('horizontal wheels and Ctrl or Cmd wheels never step', () => {
    const w = showWheel()
    expect(w.step(wheel(0, 0, { deltaX: 200 }), document.body)).toBeNull()
    expect(w.step(wheel(10, 20, { deltaX: 200 }), document.body)).toBeNull()
    expect(w.step(wheel(20, 200, { ctrlKey: true }), document.body)).toBeNull()
    expect(w.step(wheel(30, 200, { metaKey: true }), document.body)).toBeNull()
    // none of them started a gesture: the first real wheel still steps
    expect(w.step(wheel(40, 100), document.body)).toBe('next')
  })

  it('a field under the wheel keeps it', () => {
    const w = showWheel()
    const field = document.body.appendChild(document.createElement('input'))
    expect(w.step(wheel(0, 100, { target: field }), document.body)).toBeNull()
  })
})

describe('a long page keeps scrolling with the wheel while it can', () => {
  it('scrolls in the middle and steps only at the edge after a pause', () => {
    const w = showWheel()
    const mid = scroller(1000, 300)
    expect(w.step(wheel(0, 100, { target: mid.inner }), mid.root)).toBeNull()
    expect(w.step(wheel(50, -100, { target: mid.inner }), mid.root)).toBeNull()
    // the page reached its bottom while the wheel was still turning: the tail does not step
    const end = scroller(1000, 900)
    expect(w.step(wheel(100, 100, { target: end.inner }), end.root)).toBeNull()
    expect(w.step(wheel(200, 100, { target: end.inner }), end.root)).toBeNull()
    // a pause, then the wheel at the edge steps
    expect(w.step(wheel(500, 100, { target: end.inner }), end.root)).toBe('next')
  })

  it('wheel up at the top steps back; further down it scrolls', () => {
    const top = scroller(1000, 0)
    expect(showWheel().step(wheel(0, -100, { target: top.inner }), top.root)).toBe('previous')
    expect(showWheel().step(wheel(0, 100, { target: top.inner }), top.root)).toBeNull()
  })

  it('a page that fits does not scroll, so the wheel steps', () => {
    const fits = scroller(100, 0)
    expect(showWheel().step(wheel(0, 100, { target: fits.inner }), fits.root)).toBe('next')
  })
})
