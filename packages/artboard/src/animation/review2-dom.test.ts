// SPDX-License-Identifier: Apache-2.0
// Fixes from the second motion review pass (2026-10-22) that need a DOM.
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPage, createShape } from '../utils/factory'
import { artboardPlayer } from './player'
import { buildTimeline } from './timeline'

const CTX = { width: 1920, height: 1080, seed: 'review' }
let made: { target: Element; keyframes: Keyframe[] }[] = []
beforeEach(() => {
  made = []
  Object.assign(Element.prototype, {
    animate(this: Element, keyframes: Keyframe[]) {
      made.push({ target: this, keyframes })
      return { cancel() {}, pause() {}, play() {}, finish() {} }
    },
    // the outline's length in its 0–100 box, as a browser gives it
    getTotalLength: () => 200,
  })
})
afterEach(() => {
  delete (Element.prototype as { animate?: unknown }).animate
  delete (Element.prototype as { getTotalLength?: unknown }).getTotalLength
})

describe('draw-on on a shape drawn with a non-scaling stroke', () => {
  it("hides the stroke by its length on the page, not in the shape's 0–100 box", () => {
    // a 1000 × 500 rectangle: its outline is 3000 px on the page, 400 in its box
    const shape = createShape({ x: 0, y: 0, width: 1000, height: 500 })
    // solid: a dashed outline draws by its masked pieces (draw-on.test.ts)
    Object.assign(shape, { stroke: '#000', strokeWidth: 4 })
    shape.animation = { effect: 'draw-on', duration: 1000, delay: 0, trigger: 'auto', order: 0 }
    const timeline = buildTimeline({ ...createPage(), elements: [shape] }, CTX)
    const root = document.createElement('div')
    root.innerHTML = `<div data-el-id="${shape.id}"><svg viewBox="0 0 100 100" preserveAspectRatio="none"><path data-shape-d d="M0 0H100V100H0Z" vector-effect="non-scaling-stroke"/></svg></div>`
    const player = artboardPlayer(root, timeline)
    player.reset()
    void player.playAuto()
    const path = root.querySelector('path')!
    const first = made.filter((m) => m.target === path && m.keyframes[0]!.strokeDasharray).at(-1)!
      .keyframes[0]!
    const [dash, gap] = String(first.strokeDasharray).split(' ').map(Number)
    expect(dash).toBeCloseTo(3000, -1)
    expect(gap).toBeGreaterThanOrEqual(dash!)
    expect(Number(first.strokeDashoffset)).toBeGreaterThan(dash!)
    player.cancel()
  })
})

describe("playAuto's promise", () => {
  const setup = () => {
    const el = createShape({ id: 'a' })
    el.animation = { effect: 'fade', duration: 500, delay: 0, trigger: 'auto', order: 0 }
    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="a"></div>'
    return artboardPlayer(root, buildTimeline({ ...createPage(), elements: [el] }, CTX))
  }
  const settled = async (p: Promise<void>) => {
    let done = false
    void p.then(() => (done = true))
    await vi.advanceTimersByTimeAsync(0)
    return done
  }
  afterEach(() => vi.useRealTimers())

  it('resolves when the sequence ends after a seek and resume', async () => {
    vi.useFakeTimers()
    const player = setup()
    player.reset()
    const done = player.playAuto()
    player.seek(100)
    player.resume()
    await vi.advanceTimersByTimeAsync(300)
    expect(await settled(done)).toBe(false)
    await vi.advanceTimersByTimeAsync(300)
    expect(await settled(done)).toBe(true)
  })

  it('resolves at once when the show is cancelled, finished or reset', async () => {
    vi.useFakeTimers()
    for (const end of ['cancel', 'finish', 'reset'] as const) {
      const player = setup()
      player.reset()
      const done = player.playAuto()
      player[end]()
      expect(await settled(done), end).toBe(true)
    }
  })
})

describe('ghost copies', () => {
  it('are inert and carry no video or sound of their own', () => {
    const el = createShape({ id: 'w', x: 100, y: 100, width: 600, height: 400 })
    el.animation = { effect: 'window-drag', duration: 1000, delay: 0, trigger: 'auto', order: 0 }
    const root = document.createElement('div')
    root.innerHTML =
      '<div data-el-id="w"><a href="https://example.org">link</a><video src="a.mp4" autoplay></video><audio src="b.mp3"></audio></div>'
    const player = artboardPlayer(root, buildTimeline({ ...createPage(), elements: [el] }, CTX))
    player.reset()
    void player.playAuto()
    const ghosts = [...root.children].filter((n) => n.getAttribute('data-el-id') !== 'w')
    expect(ghosts.length).toBeGreaterThan(0)
    for (const g of ghosts) {
      expect(g.hasAttribute('inert')).toBe(true)
      expect(g.querySelector('video, audio')).toBeNull()
    }
    player.cancel()
  })
})

describe('before an entrance starts, in the player', () => {
  it('the element stays hidden until its step starts, then shows', () => {
    vi.useFakeTimers()
    const el = createShape({ id: 'g', x: 0, y: 0, width: 1600, height: 200 })
    el.animation = { effect: 'grid-slide', duration: 700, delay: 500, trigger: 'auto', order: 0 }
    const root = document.createElement('div')
    root.innerHTML = '<div data-el-id="g"></div>'
    const player = artboardPlayer(root, buildTimeline({ ...createPage(), elements: [el] }, CTX))
    const node = root.firstElementChild!
    player.reset()
    void player.playAuto()
    vi.advanceTimersByTime(200)
    expect(node.classList.contains('artboard-anim-hidden')).toBe(true)
    vi.advanceTimersByTime(400)
    expect(node.classList.contains('artboard-anim-hidden')).toBe(false)
    // seeking back before its start hides it again
    player.seek(100)
    expect(node.classList.contains('artboard-anim-hidden')).toBe(true)
    player.cancel()
    vi.useRealTimers()
  })
})
