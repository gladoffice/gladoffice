// SPDX-License-Identifier: Apache-2.0
// The video compositor strokes a Route draw's and a Draw on's dash exactly as the player
// cuts it (docs/spec/editors/design-animation.md, Strokes drawn on natively), smooth curves
// (S, T) measured along their length (motion/build-foundation.md, Stroke length).
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CanvasElement, ElementAnimation, ShapeElement } from '../../types'
import { createLine, createPage, createShape } from '../../utils/factory'
import { pathLength } from '../../animation/effects/path'
import { artboardPlayer } from '../../animation/player'
import { buildTimeline } from '../../animation/timeline'
import { strokeRoute } from '../../animation/parts'
import { paintVector } from './stroke-draw'
import { vectorOf, vectorParts, type VectorElement } from './stroke-plan'
import type { Ctx2D } from './draw'

const CTX = { width: 960, height: 540, seed: 'route' }
const ROUTE = 'M0 90 C20 0 50 100 70 30 S95 10 100 60'

const fx = (effect: string): ElementAnimation =>
  ({ effect, duration: 1000, delay: 0, trigger: 'auto', order: 0 }) as ElementAnimation

const route = (over: Partial<ShapeElement> = {}) =>
  createShape({
    id: 'r',
    x: 120,
    y: 140,
    width: 720,
    height: 260,
    fill: 'transparent',
    stroke: '#2d6cb0',
    strokeWidth: 6,
    strokeCap: 'round',
    path: ROUTE,
    animation: fx('route-draw'),
    ...over,
  })

/** the dash the canvas is given for a stroke drawn `draw` of the way */
function nativeDash(el: VectorElement, draw: number) {
  const step = buildTimeline({ ...createPage(), elements: [el] }, CTX).auto.find(
    (s) => s.id === el.id,
  )!
  const v = vectorOf(el, step)
  let dash: number[] = []
  let offset = 0
  const ctx = new Proxy({ canvas: { width: 10, height: 10 } } as Record<string, unknown>, {
    get(t, k) {
      if (k in t) return t[k as string]
      if (k === 'setLineDash') return (d: number[]) => (dash = d)
      return () => undefined
    },
    set(t, k, val) {
      if (k === 'lineDashOffset') offset = val as number
      t[k as string] = val
      return true
    },
  }) as unknown as Ctx2D
  paintVector(ctx, v, { draw: [draw] })
  return { dash, offset, len: v.strokes[0]!.len, step }
}

type Made = { target: Element; keyframes: Keyframe[] }
let made: Made[] = []
const real = globalThis.Path2D
beforeEach(() => {
  made = []
  Object.assign(Element.prototype, {
    animate(this: Element, keyframes: Keyframe[]) {
      made.push({ target: this, keyframes })
      return { cancel() {}, pause() {}, play() {} }
    },
  })
  globalThis.Path2D = class {
    constructor(readonly d?: string) {}
  } as unknown as typeof Path2D
})
afterEach(() => {
  delete (Element.prototype as { animate?: unknown }).animate
  globalThis.Path2D = real
})

/** the stroke keyframes the player gives the element's drawn path (its own length `own`) */
function playerFrames(el: CanvasElement, own: number) {
  Object.assign(Element.prototype, { getTotalLength: () => own })
  const timeline = buildTimeline({ ...createPage(), elements: [el] }, CTX)
  const root = document.createElement('div')
  root.innerHTML = `<div data-el-id="${el.id}"><svg><path d="M0 0L1 1"/></svg></div>`
  const player = artboardPlayer(root, timeline)
  player.reset()
  void player.playAuto()
  const path = root.querySelector('path')!
  const kf = made.filter((m) => m.target === path && m.keyframes[0]!.strokeDasharray).at(-1)!
  player.cancel()
  delete (Element.prototype as { getTotalLength?: unknown }).getTotalLength
  return kf.keyframes
}

describe('the native dash is the player’s', () => {
  it('a path with smooth curves (S, T) is measured along its length', () => {
    // S mirrors the last control point: the same curve written out with C
    expect(pathLength(ROUTE)).toBeCloseTo(
      pathLength('M0 90 C20 0 50 100 70 30 C90 -40 95 10 100 60'),
      6,
    )
    expect(pathLength('M0 0 Q10 20 20 0 T40 0')).toBeCloseTo(
      pathLength('M0 0 Q10 20 20 0 Q30 -20 40 0'),
      6,
    )
    // an S after a line mirrors nothing: its first control point is the current point
    expect(pathLength('M0 0 L10 0 S20 10 30 0')).toBeCloseTo(
      pathLength('M0 0 L10 0 C10 0 20 10 30 0'),
      6,
    )
  })

  it('a route draw is stroked natively with the dash the player cuts, at its length on the page', () => {
    const el = route()
    const len = Math.round(pathLength(strokeRoute(el)!))
    expect(len).toBeGreaterThan(700)
    // the player's keyframes: the part's length (not the node's own, in the 0–100 box)
    const frames = playerFrames(el, 150)
    for (const f of frames) {
      const [dash, gap] = String(f.strokeDasharray).split(' ').map(Number)
      expect(dash).toBe(len)
      expect(gap).toBe(len * 2)
    }
    for (const draw of [0.1, 0.5, 0.9]) {
      const n = nativeDash(el, draw)
      expect(vectorParts(n.step).map((p) => p.part)).toEqual(['stroke'])
      expect(n.len).toBe(len)
      expect(n.dash).toEqual([len, len * 2])
      // the player's offset at that draw: 1.01·len·(1 − draw)
      expect(n.offset).toBeCloseTo(len * 1.01 * (1 - draw), 6)
    }
  })

  it('a capless line carries its length on the page, a line with an arrowhead does not', () => {
    const ray = createLine({
      id: 'l',
      width: 400,
      height: 300,
      connector: { kind: 'straight' },
      animation: fx('draw-on'),
    })
    expect(nativeDash(ray, 0.5)).toMatchObject({ len: 500, dash: [500, 1000] })
    const arrow = { ...ray, endCap: 'arrow' as const }
    const step = buildTimeline({ ...createPage(), elements: [arrow] }, CTX).auto[0]!
    expect(step.parts!.find((p) => p.part === 'stroke')!.len).toBeUndefined()
    expect(vectorParts(step).map((p) => p.part)).toEqual(['fill'])
  })
})
