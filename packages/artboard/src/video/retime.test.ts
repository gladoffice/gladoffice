// SPDX-License-Identifier: Apache-2.0
// Retiming a video scene's steps (docs/spec/video.md, 3).
import { describe, expect, it } from 'vitest'
import { createPage, createShape } from '../utils/factory'
import type { CanvasElement, ElementAnimation, Page } from '../types'
import { autoSteps, retime, snapBar, snapTime } from './retime'

const fx = (over: Partial<ElementAnimation>): ElementAnimation => ({
  effect: 'fade',
  duration: 400,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})

function scene(...els: CanvasElement[]): Page {
  const page = createPage()
  page.elements = els
  return page
}

const starts = (page: Page) => autoSteps(page).map((s) => [s.id, s.index, s.start])

describe('retiming', () => {
  it("retiming one step keeps every other step's start", () => {
    const a = createShape({ id: 'a', animation: fx({ order: 0, delay: 200 }) })
    const b = createShape({ id: 'b', animation: fx({ order: 1, delay: 500 }) })
    const c = createShape({
      id: 'c',
      animation: fx({ order: 2, delay: 300 }),
      animations: [fx({ order: 3, delay: 1000, effect: 'pulse' })],
    })
    const page = scene(a, b, c)
    expect(starts(page)).toEqual([
      ['a', 0, 200],
      ['b', 0, 700],
      ['c', 0, 1000],
      ['c', 1, 2000],
    ])
    expect(retime(page, { id: 'b', index: 0 }, { start: 900 })).toBe(true)
    expect(starts(page)).toEqual([
      ['a', 0, 200],
      ['b', 0, 900],
      ['c', 0, 1000],
      ['c', 1, 2000],
    ])
    // a duration alone changes nothing else
    retime(page, { id: 'c', index: 1 }, { duration: 1500 })
    expect(c.animations![0]!.duration).toBe(1500)
    expect(starts(page).at(-1)).toEqual(['c', 1, 2000])
  })

  it('a step dragged past another swaps their order', () => {
    const a = createShape({ id: 'a', animation: fx({ order: 0, delay: 0 }) })
    const b = createShape({ id: 'b', animation: fx({ order: 1, delay: 500 }) })
    const page = scene(a, b)
    retime(page, { id: 'a', index: 0 }, { start: 800 })
    expect(starts(page)).toEqual([
      ['b', 0, 500],
      ['a', 0, 800],
    ])
    expect([b.animation!.order, b.animation!.delay]).toEqual([0, 500])
    expect([a.animation!.order, a.animation!.delay]).toEqual([1, 300])
  })

  it('a timed element counts its steps from its start; a click step is automatic', () => {
    const a = createShape({ id: 'a', time: { start: 1000 }, animation: fx({ delay: 200 }) })
    const b = createShape({ id: 'b', animation: fx({ order: 1, delay: 100, trigger: 'click' }) })
    const loop = createShape({ id: 'l', animation: fx({ trigger: 'loop', effect: 'pulse' }) })
    const page = scene(a, b, loop)
    expect(starts(page)).toEqual([
      ['a', 0, 1200],
      ['b', 0, 300],
    ])
    // dragged to 1500 on the scene's clock: 500 ms on the chain after its element's start
    retime(page, { id: 'a', index: 0 }, { start: 1500 })
    expect(starts(page)).toEqual([
      ['b', 0, 300],
      ['a', 0, 1500],
    ])
    // never before the element's own start
    retime(page, { id: 'a', index: 0 }, { start: 0 })
    expect(starts(page).find((s) => s[0] === 'a')).toEqual(['a', 0, 1000])
    expect(retime(page, { id: 'l', index: 0 }, { start: 10 })).toBe(false)
  })

  it('a moved synced step stops following its element', () => {
    const a = createShape({ id: 'a', animation: fx({ order: 0 }) })
    const b = createShape({ id: 'b', animation: fx({ order: 1, sync: 'a' }) })
    const page = scene(a, b)
    retime(page, { id: 'b', index: 0 }, { start: 700 })
    expect(b.animation!.sync).toBeUndefined()
    expect(starts(page)).toEqual([
      ['a', 0, 0],
      ['b', 0, 700],
    ])
  })
})

describe('snapping', () => {
  it('a bar snaps to the playhead, to edges and to 100 ms', () => {
    const opts = { targets: [1234, 3000, 5000], tolerance: 60 }
    // the playhead at 1234
    expect(snapTime(1250, opts)).toBe(1234)
    // a scene end, another bar's edge
    expect(snapTime(4970, opts)).toBe(5000)
    expect(snapTime(3040, opts)).toBe(3000)
    // away from every target: the nearest 100 ms
    expect(snapTime(2160, opts)).toBe(2200)
    // off: whole ms
    expect(snapTime(2160.4, { ...opts, on: false })).toBe(2160)
    // a bar 1000 ms long snaps by its end too, keeping its length
    expect(snapBar(1990, 1000, opts)).toBe(2000)
    expect(snapBar(1240, 1000, opts)).toBe(1234)
    expect(snapBar(3990, 1000, opts)).toBe(4000)
    expect(snapBar(2020, 1000, opts)).toBe(2000)
  })
})
