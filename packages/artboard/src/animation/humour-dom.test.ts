// SPDX-License-Identifier: Apache-2.0
// The humour effects in the live player and the website hooks (docs/spec/motion.md, 9.8):
// pieces beside the element on the player's clock, the page shake, loops that stop, and
// the cursor trail. Run on the player as exported (serialized) too.
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { compileEffect, type Step } from './timeline'
import { artboardPlayer, PLAYER_SOURCE } from './player'
import { artboardHooks, HOOKS_SOURCE } from './hooks'
import { TRAIL_SOURCE, trailNeeded } from './trail'
import { frameCss } from './keyframes'

const CTX = { width: 1920, height: 1080, seed: 'test' }

/** a step as buildTimeline compiles it, for an element at (100, 50) of 300 × 120 */
function step(id: string, effect: string, over: Partial<Step> = {}, trigger?: 'loop' | 'hover') {
  const duration = over.duration ?? 1300
  return {
    id,
    effect: effect as Step['effect'],
    duration,
    delay: 0,
    ...compileEffect(
      { effect, duration, ...(trigger ? { trigger } : {}) },
      { id, type: 'shape', x: 100, y: 50, width: 300, height: 120, rotation: 0 },
      CTX,
    ),
    ...(trigger === 'loop' ? { kind: 'loop' as const } : {}),
    ...over,
  } as Step
}

type Stub = {
  target: Element
  keyframes: Keyframe[]
  options: KeyframeAnimationOptions
  cancel: ReturnType<typeof vi.fn>
  pause: ReturnType<typeof vi.fn>
  play: ReturnType<typeof vi.fn>
  onfinish: (() => void) | null
}
let made: Stub[] = []
beforeEach(() => {
  made = []
  Object.assign(HTMLElement.prototype, {
    animate(this: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
      const a: Stub = {
        target: this,
        keyframes,
        options,
        cancel: vi.fn(),
        pause: vi.fn(),
        play: vi.fn(),
        onfinish: null,
      }
      made.push(a)
      return a
    },
  })
})
afterEach(() => {
  delete (HTMLElement.prototype as { animate?: unknown }).animate
  vi.useRealTimers()
})

function page() {
  const root = document.createElement('div')
  root.innerHTML =
    '<div data-el-id="b" style="position:absolute;left:100px;top:50px;width:300px;height:120px">hi</div>'
  document.body.appendChild(root)
  return { root, el: root.querySelector('[data-el-id="b"]') as HTMLElement }
}

function run(make: typeof artboardPlayer) {
  it('pieces are placed beside the element, play on the clock and are removed', () => {
    vi.useFakeTimers()
    const { root, el } = page()
    const chat = step('b', 'chat-pop')
    const p = make(root, { auto: [chat], clicks: [] })
    p.reset()
    void p.playAuto()
    const dots = Array.from(root.querySelectorAll('i'))
    expect(dots).toHaveLength(3)
    // siblings after the element, at its corner plus their own place
    expect(el.nextSibling).toBe(dots[0])
    expect(dots[0]!.style.left).toBe(`${100 + chat.pieces![0]!.x}px`)
    expect(dots[0]!.style.top).toBe(`${50 + chat.pieces![0]!.y}px`)
    expect(dots[0]!.style.opacity).toBe('0')
    expect(dots[0]!.getAttribute('aria-hidden')).toBe('true')
    const dot = made.find((a) => a.target === dots[0])!
    expect(dot.options).toMatchObject({ duration: 1300, fill: 'forwards', iterations: 1 })
    expect(dot.keyframes[0]).toEqual({
      offset: 0,
      easing: 'linear',
      ...frameCss(chat.pieces![0]!.kf[0]!),
    })
    // seeking rebuilds them once
    p.seek(400)
    expect(root.querySelectorAll('i')).toHaveLength(3)
    p.resume()
    vi.advanceTimersByTime(1400)
    expect(root.querySelectorAll('i')).toHaveLength(0)
    p.reset()
    void p.playAuto()
    p.finish()
    expect(root.querySelectorAll('i')).toHaveLength(0)
    root.remove()
  })

  it('trail copies are copies of the element without its id', () => {
    const { root } = page()
    const p = make(root, { auto: [step('b', 'window-drag', { duration: 1000 })], clicks: [] })
    p.reset()
    void p.playAuto()
    const copies = Array.from(root.children).slice(1) as HTMLElement[]
    expect(copies).toHaveLength(3)
    for (const c of copies) {
      expect(c.hasAttribute('data-el-id')).toBe(false)
      expect(c.textContent).toBe('hi')
      expect(c.classList.contains('artboard-anim-hidden')).toBe(false)
    }
    expect(root.querySelectorAll('[data-el-id="b"]')).toHaveLength(1)
    p.cancel()
    expect(root.children).toHaveLength(1)
    root.remove()
  })

  it('the page shakes with caption slam', () => {
    const { root } = page()
    const slam = step('b', 'caption-slam', { duration: 500 })
    const p = make(root, { auto: [slam], clicks: [] })
    p.reset()
    void p.playAuto()
    const shake = made.find((a) => a.target === root)!
    expect(shake.options).toMatchObject({ composite: 'add', duration: 500 })
    expect(shake.keyframes.map((k) => k.translate)).toEqual(
      slam.kf!.map((f) => `${f.shake![0]}px ${f.shake![1]}px`),
    )
    const own = made.find((a) => a.target !== root)!
    expect(own.keyframes[0]!.scale).toBe('1.4')
    root.remove()
  })

  it('a filter, a squash and a polygon play as CSS', () => {
    const { root } = page()
    const fry = step('b', 'deep-fry', { duration: 1000 }, 'loop')
    const ring = step('b', 'annotate', { duration: 450 })
    const drop = step('b', 'tier-drop', { duration: 1530 })
    for (const s of [fry, ring, drop]) {
      made = []
      const p = make(root, { auto: [s], clicks: [] })
      p.reset()
      void p.playAuto()
      const a = made.find((x) => x.target !== root)!
      expect(a.keyframes).toEqual(
        s.kf!.map((f) => {
          const { 'clip-path': clipPath, ...rest } = frameCss(f)
          return { offset: f.o, easing: s.ease, ...rest, ...(clipPath ? { clipPath } : {}) }
        }),
      )
      p.cancel()
    }
    expect(String(made.length)).toBeTruthy()
    root.remove()
  })

  it('a loop that stops plays its periods, then lets go', () => {
    vi.useFakeTimers()
    const { root } = page()
    const blink = step('b', 'blink', { duration: 1000 }, 'loop')
    expect(blink.reps).toBe(5)
    const p = make(root, { auto: [], clicks: [], loops: [blink] })
    p.reset()
    void p.playAuto()
    const a = made[0]!
    expect(a.options.iterations).toBe(5)
    vi.advanceTimersByTime(4900)
    expect(a.cancel).not.toHaveBeenCalled()
    vi.advanceTimersByTime(200)
    expect(a.cancel).toHaveBeenCalled()
    root.remove()
  })
}

describe('the live player', () => run(artboardPlayer))
describe('PLAYER_SOURCE (serialized)', () =>
  run(new Function(`return ${PLAYER_SOURCE}`)() as typeof artboardPlayer))

describe('the cursor trail', () => {
  const fine = (on: boolean) =>
    (window.matchMedia = ((q: string) => ({ matches: q.includes('fine') ? on : false })) as never)
  const revived = new Function(`return ${HOOKS_SOURCE}`)() as typeof artboardHooks
  // the trail is its own module (trail.ts), which an exported page with one carries
  const g = globalThis as { motionTrail?: unknown }
  beforeEach(() => {
    g.motionTrail = new Function(`${TRAIL_SOURCE}; return motionTrail`)()
  })
  afterEach(() => {
    delete g.motionTrail
  })
  it('the trail module comes only with a page that has a cursor trail', () => {
    const trail = step('b', 'cursor-trail', { duration: 600, kind: 'hover' }, 'hover')
    expect(trailNeeded({ hover: [trail] })).toBe(true)
    expect(trailNeeded({ hover: [] })).toBe(false)
    expect(HOOKS_SOURCE).not.toContain('2147483647')
  })

  for (const [name, hooks] of [
    ['hooks', artboardHooks],
    ['HOOKS_SOURCE', revived],
  ] as const)
    it(`cursor trail follows a fine pointer on websites only (${name})`, () => {
      for (const on of [true, false]) {
        fine(on)
        const { root, el } = page()
        const trail = step('b', 'cursor-trail', { duration: 600, kind: 'hover' }, 'hover')
        hooks(root, artboardPlayer(root, { auto: [], clicks: [] }), {
          auto: [],
          clicks: [],
          hover: [trail],
        })
        const before = document.querySelectorAll('body > i').length
        for (let i = 0; i < 40; i++)
          el.dispatchEvent(
            Object.assign(new Event('pointermove'), { clientX: 10 * i, clientY: 20 }),
          )
        const stars = Array.from(document.querySelectorAll<HTMLElement>('body > i')).slice(before)
        if (!on) expect(stars).toHaveLength(0)
        else {
          // one every 50 ms of pointer time at most, twelve alive at most
          expect(stars.length).toBeGreaterThan(0)
          expect(stars.length).toBeLessThanOrEqual(12)
          expect(stars[0]!.style.background).toBeTruthy()
          // each fades and is gone
          for (const a of made.filter((x) => stars.includes(x.target as HTMLElement)))
            a.onfinish?.()
          expect(document.querySelectorAll('body > i').length).toBe(before)
        }
        root.remove()
      }
    })
})
