// SPDX-License-Identifier: Apache-2.0
// Draw on over a stretch of the stroke, from its start, its end or its middle
// (docs/spec/motion/build-foundation.md, Draw range).
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ElementAnimation } from '../types'
import { createPage, createShape } from '../utils/factory'
import { frameAt } from './frame'
import { artboardPlayer } from './player'
import { sampleTimeline } from './sample'
import { buildTimeline } from './timeline'

const CTX = { width: 1920, height: 1080, seed: 'range' }

const line = (params?: Record<string, string | number>, path = 'M0 50L100 50') =>
  Object.assign(createShape({ id: 'l', x: 0, y: 0, width: 400, height: 20 }), {
    path,
    fill: 'transparent',
    stroke: '#0a5',
    strokeWidth: 8,
    strokeCap: 'round' as const,
    animation: {
      effect: 'draw-on',
      duration: 1000,
      delay: 0,
      trigger: 'auto',
      order: 0,
      easing: 'linear',
      ...(params ? { params } : {}),
    } as ElementAnimation,
  })

/** the compiled step of `el`'s draw-on, its stroke part, and the stretch at share q */
function compiled(el: ReturnType<typeof line>) {
  const timeline = buildTimeline({ ...createPage(), elements: [el] }, CTX)
  const step = timeline.auto.find((s) => s.id === 'l')!
  const stroke = step.parts!.find((p) => p.part === 'stroke')!
  const at = (q: number) => frameAt(stroke.kf, q)
  return { timeline, step, stroke, at }
}

describe('draw range', () => {
  it("draw-on at half its run draws half the line's length", () => {
    // fill 0: the stroke takes the whole run
    const { at } = compiled(line({ fill: 0 }))
    expect(at(0.5).draw).toBeCloseTo(0.5, 2)
    expect(at(0.5).drawFrom).toBeUndefined()
  })

  it('draw-on from 0.2 to 0.8 draws only that stretch', () => {
    const { at, stroke, step } = compiled(line({ fill: 0, from: 0.2, to: 0.8 }))
    expect(at(0).drawFrom).toBeCloseTo(0.2, 3)
    expect(at(0).draw).toBeCloseTo(0.2, 3)
    expect(at(0.5).drawFrom).toBeCloseTo(0.2, 3)
    expect(at(0.5).draw).toBeCloseTo(0.5, 2)
    expect(at(1).drawFrom).toBeCloseTo(0.2, 3)
    expect(at(1).draw).toBeCloseTo(0.8, 3)
    // sampled per frame, linear between: the browser's interpolation is the sampler's
    expect(stroke.kf.length).toBeGreaterThan(30)
    expect(stroke.ease).toBe('linear')
    // a ranged stroke carries its length on the page
    expect(stroke.len).toBe(400)
    // and stays drawn as it ends
    expect(step.hold).toBe(true)
  })

  it('draw-on reverse and center draw from the end and from the middle', () => {
    const reverse = compiled(line({ fill: 0, direction: 'reverse' })).at
    expect(reverse(0.25).drawFrom).toBeCloseTo(0.75, 2)
    expect(reverse(0.25).draw).toBeCloseTo(1, 3)
    const center = compiled(line({ fill: 0, direction: 'center', from: 0.2, to: 0.8 })).at
    expect(center(0.5).drawFrom).toBeCloseTo(0.35, 2)
    expect(center(0.5).draw).toBeCloseTo(0.65, 2)
    // the whole stroke, reversed, ends at rest: no hold
    expect(compiled(line({ direction: 'reverse' })).step.hold).toBeUndefined()
  })

  it('a ranged draw-on holds its stretch once drawn', () => {
    const { timeline } = compiled(line({ fill: 0, from: 0.2, to: 0.8 }))
    const later = sampleTimeline(timeline, 4000).get('l@stroke')!
    expect(later.drawFrom).toBeCloseTo(0.2, 3)
    expect(later.draw).toBeCloseTo(0.8, 3)
  })

  it('an outline of several pieces runs the range over their total length', () => {
    // two pieces of 400 px: 0.25 to 0.75 is the second half of the first and the first of the second
    const { step } = compiled(line({ fill: 0, from: 0.25, to: 0.75 }, 'M0 20L100 20M0 80L100 80'))
    const [a, b] = step.parts!.filter((p) => p.part.startsWith('piece-'))
    expect(frameAt(a!.kf, 1)).toMatchObject({ drawFrom: 0.5, draw: 1 })
    expect(frameAt(b!.kf, 1)).toMatchObject({ drawFrom: 0, draw: 0.5 })
    expect(frameAt(b!.kf, 0.25).draw).toBe(0)
  })
})

describe('draw range in the player', () => {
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
  })

  /** the dash keyframes the player gives the stroke of `el` */
  function dashes(el: ReturnType<typeof line>) {
    const timeline = buildTimeline({ ...createPage(), elements: [el] }, CTX)
    const root = document.createElement('div')
    root.innerHTML = `<div data-el-id="l"><svg><path d="M0 10L400 10"/></svg></div>`
    const player = artboardPlayer(root, timeline)
    player.reset()
    void player.playAuto()
    const path = root.querySelector('path')!
    const kf = made.filter((m) => m.target === path && m.keyframes[0]!.strokeDasharray).at(-1)!
    player.cancel()
    return kf.keyframes.map((k) => ({
      dash: String(k.strokeDasharray).split(' ').map(Number) as [number, number],
      offset: Number(k.strokeDashoffset),
    }))
  }

  it('a ranged draw-on shows nothing before it starts', () => {
    const [first] = dashes(line({ direction: 'center', from: 0.2, to: 0.8 }))
    // the undrawn dash lies wholly before the path's start: no round cap's dot in the middle
    expect(first!.offset).toBeGreaterThanOrEqual(400)
    expect(first!.dash[0]).toBeLessThanOrEqual(400)
  })

  it("the player's dash shows drawFrom..draw", () => {
    const frames = dashes(line({ fill: 0, from: 0.2, to: 0.8 }))
    const last = frames.at(-1)!
    // a dash of 0.6 L starting 0.2 L along, the gap past the end
    expect(last.dash[0]).toBeCloseTo(240, 3)
    expect(last.dash[1]).toBeCloseTo(400 * 2.4, 3)
    expect(last.offset).toBeCloseTo(-80, 3)
  })
})
