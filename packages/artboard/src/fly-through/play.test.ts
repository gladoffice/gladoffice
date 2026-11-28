// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { placeholderKind } from './placeholder'
import { playFlyThroughMove } from './play'
import { flyThroughTrack } from './track'

const track = flyThroughTrack(
  { kind: 'strip', theme: 'meadow', stops: { b: { duration: 1000, ease: 'linear' } } },
  [{ id: 'a' }, { id: 'b' }],
  { width: 1920, height: 1080 },
)

const run = async (reduced: boolean) => {
  let clock = 0
  const drawn: [number, boolean | undefined][] = []
  const planes: number[] = []
  await playFlyThroughMove({
    track,
    kind: placeholderKind,
    layer: {
      ready: Promise.resolve(),
      draw: (t, m) => drawn.push([t, m]),
      resize() {},
      update() {},
      destroy() {},
    },
    from: 0,
    to: 1,
    reduced,
    onPlanes: (shots) => planes.push(shots.length),
    now: () => clock,
    frame: (step) => {
      clock += 250
      step()
    },
  })
  return { drawn, planes }
}

describe('playFlyThroughMove', () => {
  it('draws each frame of the move, moving, and ends at rest on the arriving stop', async () => {
    const { drawn, planes } = await run(false)
    expect(drawn).toEqual([
      [0, true],
      [0.25, true],
      [0.5, true],
      [0.75, true],
      [1, false],
    ])
    expect(planes.at(-1)).toBe(1)
  })

  it('a direct jump goes straight from the leaving stop to the arriving one in at most 2.5 s', async () => {
    const space = flyThroughTrack(
      { kind: 'space' },
      [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }],
      {
        width: 1920,
        height: 1080,
      },
    )
    let clock = 0
    const jumps: (number | undefined)[] = []
    const planeTracks: (number | undefined)[] = []
    await playFlyThroughMove({
      track: space,
      kind: { ...placeholderKind, planes: (tr) => (planeTracks.push(tr.jump?.to), []) },
      layer: {
        ready: Promise.resolve(),
        draw: (_t, _m, jump) => jumps.push(jump?.jump?.to),
        resize() {},
        update() {},
        destroy() {},
      },
      from: 0,
      to: 3,
      reduced: false,
      onPlanes() {},
      now: () => clock,
      frame: (step) => {
        clock += 1000
        step()
      },
    })
    // 1800 ms × 1.6, capped at 2.5 s: three frames moving on the jump view, then at rest
    expect(jumps).toEqual([3, 3, 3, undefined])
    expect(planeTracks).toEqual([3, 3, 3, undefined])
  })

  it('reduced motion draws the arriving stop at once', async () => {
    expect((await run(true)).drawn).toEqual([[1, false]])
  })
})
