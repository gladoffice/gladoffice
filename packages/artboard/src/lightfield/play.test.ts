// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A light field played live (docs/spec/editors/design-objects.md, Light fields), with a fake
// drawing, clock and frame scheduler.
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LightField } from '../types-lightfield'
import { LIVE_MAX_SIDE, playField, type FieldDrawing } from './play'

const FIELD: LightField = { still: 2600, layers: [{ kind: 'strands' }] }

/** a clock, a frame queue, a fake drawing that records each call and takes `cost` ms */
function rig(cost = 5) {
  let t = 1000
  const queue: (() => void)[] = []
  const calls: { ms: number; width: number; height: number }[] = []
  const drawing: FieldDrawing = {
    draw: ((_ctx: unknown, _f: LightField, ms: number, width: number, height: number) => {
      calls.push({ ms, width, height })
      t += cost
    }) as never,
    sample: async () => ({}),
  }
  const opts = {
    now: () => t,
    frame: (run: () => void) => queue.push(run),
    cancel: (id: number) => void (queue[id - 1] = () => {}),
  }
  /** runs the frames queued so far, `step` ms apart */
  const run = (step = 16) => {
    for (const f of queue.splice(0)) {
      t += step
      f()
    }
  }
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
  return {
    drawing,
    opts,
    calls,
    run,
    tick,
    advance: (ms: number) => (t += ms),
    get cost() {
      return cost
    },
    set cost(v: number) {
      cost = v
    },
  }
}

describe('a light field played live', () => {
  afterEach(() => vi.restoreAllMocks())

  it("a light field plays from its clock's start at the canvas's size, capped at 1280 px", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never)
    const r = rig()
    const canvas = document.createElement('canvas')
    playField(canvas, FIELD, r.drawing, { ...r.opts, size: () => ({ width: 960, height: 540 }) })
    await r.tick()
    r.run()
    r.run()
    expect(r.calls.map((c) => [c.width, c.height])).toEqual([
      [960, 540],
      [960, 540],
    ])
    // its clock counts from when it started, on every frame
    expect(r.calls[0]!.ms).toBe(16)
    expect(r.calls[1]!.ms).toBeGreaterThan(r.calls[0]!.ms)
    // a full-screen field on a sharp screen stays within the cap, its proportions kept
    const big = rig()
    playField(canvas, FIELD, big.drawing, {
      ...big.opts,
      size: () => ({ width: 3840, height: 2160 }),
    })
    await big.tick()
    big.run()
    expect(big.calls[0]).toMatchObject({ width: LIVE_MAX_SIDE, height: 720 })
  })

  it('the picture under the canvas is hidden from the first frame', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never)
    const r = rig()
    const picture = document.createElement('img')
    const stop = playField(document.createElement('canvas'), FIELD, r.drawing, {
      ...r.opts,
      picture,
      size: () => ({ width: 100, height: 100 }),
    })
    await r.tick()
    expect(picture.style.visibility).toBe('')
    r.run()
    expect(picture.style.visibility).toBe('hidden')
    stop()
    expect(picture.style.visibility).toBe('')
  })

  it('reduced motion draws the still moment once', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never)
    const r = rig()
    playField(document.createElement('canvas'), FIELD, r.drawing, {
      ...r.opts,
      still: true,
      size: () => ({ width: 100, height: 100 }),
    })
    await r.tick()
    r.run()
    r.run()
    expect(r.calls.map((c) => c.ms)).toEqual([2600])
  })

  it('a slow drawing lowers the resolution', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never)
    const r = rig(60)
    playField(document.createElement('canvas'), FIELD, r.drawing, {
      ...r.opts,
      size: () => ({ width: 1000, height: 500 }),
    })
    await r.tick()
    for (let i = 0; i < 4; i++) r.run()
    // three slow frames, then a fifth less
    expect(r.calls.map((c) => c.width)).toEqual([1000, 1000, 1000, 800])
    for (let i = 0; i < 30; i++) r.run()
    // never below 35 %
    expect(r.calls.at(-1)!.width).toBe(350)
  })

  it('stop ends the loop', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never)
    const r = rig()
    const stop = playField(document.createElement('canvas'), FIELD, r.drawing, {
      ...r.opts,
      size: () => ({ width: 100, height: 100 }),
    })
    await r.tick()
    r.run()
    stop()
    r.run()
    r.run()
    expect(r.calls).toHaveLength(1)
    // stopped before its targets were sampled: it never draws
    const early = rig()
    playField(document.createElement('canvas'), FIELD, early.drawing, early.opts)()
    await early.tick()
    early.run()
    expect(early.calls).toHaveLength(0)
  })
})
