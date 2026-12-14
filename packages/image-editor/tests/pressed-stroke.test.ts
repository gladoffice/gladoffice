// SPDX-License-Identifier: Apache-2.0
// A press before the stroke engine has loaded (docs/spec/image-editor.md, Brush engine ›
// Loading): its points wait, and paint all at once when the engine arrives.
import { describe, expect, it, vi } from 'vitest'
import { PressedStroke, type Painting } from '../src/editor/pressed-stroke'

function recorder(): Painting & { points: number[][]; finished: boolean } {
  return {
    points: [],
    finished: false,
    box: [0, 0, 1, 1],
    to(x, y, p, t) {
      this.points.push([x, y, p ?? 1, t ?? 0])
    },
    finish() {
      this.finished = true
    },
  }
}

describe('PressedStroke', () => {
  it('a press before the engine loads paints its points once it arrives', async () => {
    const painting = recorder()
    let arrive!: (p: Painting) => void
    let caught = 0
    const s = new PressedStroke(
      () => new Promise<Painting>((resolve) => (arrive = resolve)),
      () => caught++,
    )
    s.to(1, 2, 0.5, 10)
    s.to(3, 4, 0.7, 20)
    expect(s.box[0]).toBe(Infinity)
    await vi.waitFor(() => expect(arrive).toBeDefined())
    arrive(painting)
    expect(await s.ready).toBe(true)
    expect(painting.points).toEqual([
      [1, 2, 0.5, 10],
      [3, 4, 0.7, 20],
    ])
    expect(caught).toBe(1)
    s.to(5, 6, 1, 30)
    expect(painting.points).toHaveLength(3)
    expect(s.box).toEqual([0, 0, 1, 1])
    s.finish()
    expect(painting.finished).toBe(true)
  })

  it('a dropped press paints nothing when the engine arrives', async () => {
    const painting = recorder()
    let arrive!: (p: Painting) => void
    const s = new PressedStroke(
      () => new Promise<Painting>((resolve) => (arrive = resolve)),
      () => {},
    )
    s.to(1, 2)
    s.drop()
    await vi.waitFor(() => expect(arrive).toBeDefined())
    arrive(painting)
    expect(await s.ready).toBe(false)
    expect(painting.points).toEqual([])
  })

  it('a dropped press settles at once, before its media arrive', async () => {
    const s = new PressedStroke(
      () => new Promise<Painting>(() => {}),
      () => {},
    )
    s.drop()
    expect(await s.ready).toBe(false)
    expect(s.waiting).toBe(false)
  })

  it('a press with everything loaded paints at once', async () => {
    const painting = recorder()
    const first = new PressedStroke(
      () => recorder(),
      () => {},
    )
    await first.ready
    const s = new PressedStroke(
      () => painting,
      () => {},
    )
    s.to(1, 1)
    expect(painting.points).toHaveLength(1)
  })
})
