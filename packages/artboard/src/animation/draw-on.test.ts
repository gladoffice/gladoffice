// SPDX-License-Identifier: Apache-2.0
// A stroke drawn along its length shows nothing of itself before it starts: no dot from a
// round cap, no stray dash from a length measured short (docs/spec/motion.md, 9.36).
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createPage, createShape } from '../utils/factory'
import { pathLength, pathPoints } from './effects/path'
import { artboardPlayer } from './player'
import { buildTimeline } from './timeline'

const CTX = { width: 1920, height: 1080, seed: 'draw' }

/**
 * Whether a dash of `dasharray` at `offset` touches a path `length` long anywhere,
 * an end included (a dash of no length still paints a round or square cap)
 */
function paints(dasharray: string, offset: string, length: number): boolean {
  const [dash, gap] = dasharray.split(' ').map(Number) as [number, number]
  const period = dash + gap
  const o = Number(offset)
  for (let m = -2; m * period - o <= length; m++) {
    const from = m * period - o
    if (from + dash >= 0 && from <= length) return true
  }
  return false
}

/** a circle of radius 50 written with two arcs, and its true length */
const CIRCLE = 'M0 50 A50 50 0 1 1 100 50 A50 50 0 1 1 0 50'
const ROUND = 2 * Math.PI * 50

type Made = { target: Element; keyframes: Keyframe[] }
let made: Made[] = []
beforeEach(() => {
  made = []
  Object.assign(Element.prototype, {
    animate(this: Element, keyframes: Keyframe[]) {
      made.push({ target: this, keyframes })
      return { cancel() {}, pause() {}, play() {} }
    },
  })
})
afterEach(() => {
  delete (Element.prototype as { animate?: unknown }).animate
  delete (Element.prototype as { getTotalLength?: unknown }).getTotalLength
})

/** the stroke keyframes the player gives `path` for a draw-on of `shape` */
function strokeFrames(shape: ReturnType<typeof createShape>, svg: string, length: number) {
  Object.assign(Element.prototype, { getTotalLength: () => length })
  shape.animation = { effect: 'draw-on', duration: 1000, delay: 0, trigger: 'auto', order: 0 }
  const timeline = buildTimeline({ ...createPage(), elements: [shape] }, CTX)
  const root = document.createElement('div')
  root.innerHTML = `<div data-el-id="${shape.id}">${svg}</div>`
  const player = artboardPlayer(root, timeline)
  player.reset()
  void player.playAuto()
  const path = root.querySelector('path')!
  const drawn = made.filter((m) => m.target === path && m.keyframes[0]!.strokeDasharray).at(-1)!
  player.cancel()
  return drawn.keyframes
}

describe('draw-on before it starts', () => {
  it('a round-capped draw-on paints nothing before it starts', () => {
    const line = Object.assign(createShape({ x: 0, y: 0, width: 200, height: 20 }), {
      stroke: '#0a5',
      strokeWidth: 14,
      strokeCap: 'round',
    })
    const frames = strokeFrames(
      line,
      '<svg><path d="M0 10L200 10" stroke-linecap="round"/></svg>',
      200,
    )
    const first = frames[0]!
    const last = frames.at(-1)!
    expect(paints(String(first.strokeDasharray), String(first.strokeDashoffset), 200)).toBe(false)
    // and drawn in full at its end
    expect(Number(last.strokeDashoffset)).toBe(0)
    expect(Number(String(last.strokeDasharray).split(' ')[0])).toBeGreaterThanOrEqual(200)
  })

  it('an arc path draws no dashes before its start', () => {
    // measured along the arcs, not straight across them
    expect(pathLength(CIRCLE)).toBeCloseTo(ROUND, -0.5)
    const quarter = pathPoints('M100 50 A50 50 0 0 1 50 100', 2)[1]!
    expect(Math.hypot(quarter.x - 50, quarter.y - 50)).toBeCloseTo(50, 0)
    // a shape outline drawn with arcs carries its length on the page (StepPart.len)
    const ring = Object.assign(createShape({ x: 0, y: 0, width: 100, height: 100 }), {
      path: CIRCLE,
      fill: 'transparent',
      stroke: '#0a5',
      strokeWidth: 8,
    })
    const frames = strokeFrames(
      ring,
      `<svg viewBox="0 0 100 100"><path data-shape-d d="${CIRCLE}" vector-effect="non-scaling-stroke"/></svg>`,
      ROUND,
    )
    const first = frames[0]!
    const [dash] = String(first.strokeDasharray).split(' ').map(Number)
    expect(dash! / ROUND).toBeCloseTo(1, 1)
    expect(paints(String(first.strokeDasharray), String(first.strokeDashoffset), ROUND)).toBe(false)
  })

  it('a dashed shape draws by pieces even as one piece', () => {
    const route = Object.assign(createShape({ x: 0, y: 0, width: 400, height: 40 }), {
      path: 'M0 50 L100 50',
      fill: 'transparent',
      stroke: '#0a5',
      strokeWidth: 4,
      strokeStyle: 'dashed' as const,
    })
    route.animation = { effect: 'draw-on', duration: 1000, delay: 0, trigger: 'auto', order: 0 }
    const timeline = buildTimeline({ ...createPage(), elements: [route] }, CTX)
    const parts = timeline.auto.find((s) => s.id === route.id)!.parts!
    expect(parts.map((p) => p.part)).toContain('piece-0')
    expect(parts.map((p) => p.part)).not.toContain('stroke')
    expect(parts.find((p) => p.part === 'piece-0')!.len).toBe(400)
    // the player draws the piece in the mask, never the dashed stroke itself (ShapeBody's
    // markup: MotionParts.test.ts)
    const root = document.createElement('div')
    root.innerHTML =
      `<div data-el-id="${route.id}"><svg><path data-shape-d d="M0 50L100 50" stroke="none"/>` +
      '<defs><mask id="m"><path data-motion-part="piece-0" d="M0 50L100 50" stroke="#fff"/></mask></defs>' +
      '<g mask="url(#m)"><path d="M0 50L100 50" stroke="#0a5" stroke-dasharray="8 6"/></g></svg></div>'
    const player = artboardPlayer(root, timeline)
    player.reset()
    void player.playAuto()
    const drawn = made
      .filter((m) => m.keyframes.some((k) => k.strokeDasharray))
      .map((m) => m.target.getAttribute('data-motion-part'))
    player.cancel()
    // (reset and play each start it)
    expect(drawn.length).toBeGreaterThan(0)
    expect(new Set(drawn)).toEqual(new Set(['piece-0']))
  })

  it('a length measured short still shows no second dash before the start', () => {
    const line = Object.assign(createShape({ x: 0, y: 0, width: 200, height: 20 }), {
      stroke: '#0a5',
      strokeWidth: 4,
    })
    // the node's own length, as the player reads it, is 200; the stroke really is 1.8 × that
    const first = strokeFrames(line, '<svg><path d="M0 10L200 10"/></svg>', 200)[0]!
    expect(paints(String(first.strokeDasharray), String(first.strokeDashoffset), 360)).toBe(false)
  })
})
