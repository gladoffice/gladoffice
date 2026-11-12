// SPDX-License-Identifier: Apache-2.0
// What the timeline draws (docs/spec/video.md, 3).
import { describe, expect, it } from 'vitest'
import { createPage, createShape } from '../utils/factory'
import type { AudioClip, CanvasElement, ElementAnimation } from '../types'
import { audioLanes, sceneBlocks, sceneEdges, sceneRows } from './rows'

const fx = (over: Partial<ElementAnimation>): ElementAnimation => ({
  effect: 'fade',
  duration: 400,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...over,
})

describe('timeline rows', () => {
  it("rows list the scene's elements front first with their effects' times", () => {
    const back = createShape({ id: 'back', animation: fx({ order: 0, delay: 100 }) })
    const front = createShape({
      id: 'front',
      time: { start: 1000, end: 4000 },
      animation: fx({ order: 1, delay: 200, duration: 600 }),
      animations: [
        fx({ order: 2, delay: 1000, effect: 'fade-out' }),
        fx({ trigger: 'loop', effect: 'pulse', duration: 800 }),
      ],
    })
    const hidden = createShape({ id: 'hidden', hidden: true })
    const page = createPage()
    page.elements = [back, front, hidden]
    page.advanceAfter = 6000
    const rows = sceneRows(page)
    expect(rows.map((r) => r.id)).toEqual(['front', 'back'])
    const [f, b] = rows
    expect([f!.start, f!.end, f!.timed]).toEqual([1000, 4000, true])
    expect([b!.start, b!.end, b!.timed]).toEqual([0, 6000, false])
    expect(b!.segments.map((s) => [s.kind, s.start, s.end])).toEqual([['entrance', 100, 500]])
    // the front's entrance: 300 ms on the chain plus its start; its exit 1000 ms later
    expect(f!.segments.map((s) => [s.kind, s.ref.index, s.start, s.end, s.retimable])).toEqual([
      ['entrance', 0, 1300, 1900, true],
      ['exit', 1, 2300, 2700, true],
      // the loop: after the automatic sequence, to the scene's end
      ['loop', 2, 2700, 6000, false],
    ])
    expect(sceneEdges(rows, 6000, 'front').sort((x, y) => x - y)).toEqual([0, 100, 500, 6000])
  })

  it("a group is one row with its children's effects", () => {
    const kid = createShape({ id: 'kid', animation: fx({ delay: 300 }) })
    const group = {
      ...createShape({ id: 'g', time: { start: 500 } }),
      type: 'group',
      children: [kid],
    } as unknown as CanvasElement
    const page = createPage()
    page.elements = [group]
    const [row] = sceneRows(page)
    expect(row!.id).toBe('g')
    expect(row!.segments.map((s) => [s.ref.id, s.start])).toEqual([['kid', 800]])
  })

  it('scenes follow each other on the clock and the audio lanes are fixed', () => {
    const a = createPage()
    const b = createPage()
    b.hidden = true
    const c = createPage()
    c.advanceAfter = 2000
    expect(sceneBlocks({ pages: [a, b, c] }).map((s) => [s.index, s.start, s.length])).toEqual([
      [0, 0, 5000],
      [2, 5000, 2000],
    ])
    const clip = (id: string, track: AudioClip['track'], start: number): AudioClip => ({
      id,
      track,
      start,
      duration: 1000,
      name: id,
      src: 'applause',
    })
    const lanes = audioLanes({
      audio: [clip('m2', 'music', 900), clip('v', 'voice', 0), clip('m1', 'music', 0)],
    })
    expect(lanes.map((l) => [l.track, l.clips.map((c) => c.id)])).toEqual([
      ['music', ['m1', 'm2']],
      ['sfx', []],
      ['voice', ['v']],
    ])
  })
})
