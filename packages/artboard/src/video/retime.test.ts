// SPDX-License-Identifier: Apache-2.0
// Retiming a video scene's steps (docs/spec/video.md, 3).
import { describe, expect, it } from 'vitest'
import { createPage, createShape } from '../utils/factory'
import type { CanvasElement, ElementAnimation, Page } from '../types'
import { buildTimeline } from '../animation/timeline'
import { autoSteps, retime, snapBar, snapTime, toAbsolute, toChain } from './retime'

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
    expect([b.animation!.order, b.animation!.at]).toEqual([0, 500])
    expect([a.animation!.order, a.animation!.at]).toEqual([1, 800])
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

describe('absolute starts (docs/spec/video.md, 1 and 3)', () => {
  /** each automatic step's start as a video plays it */
  const played = (page: Page) => {
    let at = 0
    const t = buildTimeline(page, { width: 1920, height: 1080, seed: 's', video: true })
    return Object.fromEntries(t.auto.map((s) => [`${s.id}:${s.index ?? 0}`, (at += s.delay)]))
  }

  it('autoSteps reads at', () => {
    const a = createShape({ id: 'a', animation: fx({ order: 0, at: 2000 }) })
    const b = createShape({
      id: 'b',
      time: { start: 300 },
      animation: fx({ order: 1, delay: 100 }),
    })
    const page = scene(a, b)
    expect(starts(page)).toEqual([
      ['a', 0, 2000],
      ['b', 0, 2400],
    ])
    expect(Object.values(played(page))).toEqual([2000, 2400])
  })

  it('retiming a step in a video writes its at and moves no other step', () => {
    const a = createShape({ id: 'a', animation: fx({ order: 0, delay: 200 }) })
    const b = createShape({
      id: 'b',
      time: { start: 1000 },
      animation: fx({ order: 1, delay: 300 }),
    })
    const c = createShape({ id: 'c', animation: fx({ order: 2, delay: 100 }) })
    const page = scene(a, b, c)
    const before = played(page)
    expect(before).toEqual({ 'a:0': 200, 'c:0': 600, 'b:0': 1500 })
    retime(page, { id: 'a', index: 0 }, { start: 2500 })
    expect(a.animation!.at).toBe(2500)
    expect(played(page)).toEqual({ ...before, 'a:0': 2500 })
    expect(Object.fromEntries(starts(page).map(([id, i, t]) => [`${id}:${i}`, t]))).toEqual({
      ...before,
      'a:0': 2500,
    })
  })

  it('toAbsolute and toChain keep every start', () => {
    const a = createShape({ id: 'a', animation: fx({ order: 0, delay: 200 }) })
    const b = createShape({
      id: 'b',
      time: { start: 1000 },
      animation: fx({ order: 1, delay: 300 }),
      animations: [fx({ order: 3, delay: 0, trigger: 'click', effect: 'pulse' })],
    })
    const c = createShape({ id: 'c', animation: fx({ order: 2, delay: 100, sync: 'a' }) })
    const page = scene(a, b, c)
    const before = played(page)
    toAbsolute(page)
    expect([a.animation!.at, b.animation!.at, b.animations![0]!.at]).toEqual([200, 1500, 1600])
    // a click step plays as an automatic one in a video; a synced step keeps following
    expect(b.animations![0]!.trigger).toBe('auto')
    expect(c.animation!.at).toBeUndefined()
    expect(played(page)).toEqual(before)
    toChain(page)
    expect([a.animation!.at, b.animation!.at, b.animations![0]!.at]).toEqual([
      undefined,
      undefined,
      undefined,
    ])
    expect(played(page)).toEqual(before)
    // PowerPoint plays no element times: the chain is the starts themselves
    toAbsolute(page)
    toChain(page, { times: false })
    let at = 0
    const chain = buildTimeline(page).auto.map((s) => [s.id, (at += s.delay)])
    expect(chain).toContainEqual(['b', 1500])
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
