// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { placeholderKind } from './placeholder'
import { playStageMove } from './play'
import { stageTrack } from './track'

const track = stageTrack(
  { kind: 'strip', theme: 'meadow', stops: { b: { duration: 1000, ease: 'linear' } } },
  [{ id: 'a' }, { id: 'b' }],
  { width: 1920, height: 1080 },
)

const run = async (reduced: boolean) => {
  let clock = 0
  const drawn: [number, boolean | undefined][] = []
  const planes: number[] = []
  await playStageMove({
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

describe('playStageMove', () => {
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

  it('reduced motion draws the arriving stop at once', async () => {
    expect((await run(true)).drawn).toEqual([[1, false]])
  })
})
