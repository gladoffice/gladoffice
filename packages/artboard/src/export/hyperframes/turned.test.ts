// SPDX-License-Identifier: Apache-2.0
// A turned element keeps its turn under a keyframe's transform (docs/spec/video.md, 12).
import { expect, it } from 'vitest'
import { sceneMotion } from './motion'

it('an own rotation stays in every transform the keyframes write', () => {
  const kf = [
    { o: 0, wh: [0, 1] as [number, number] },
    { o: 1, wh: [1, 1] as [number, number] },
  ]
  const auto = [
    { id: 'a', effect: 'zoom' as const, duration: 500, delay: 0, kind: 'entrance' as const, kf },
  ]
  const { css } = sceneMotion(
    { auto, clicks: [] },
    {
      scope: '#s',
      name: 'm',
      sceneWindow: { start: 0, duration: 1000 },
      turns: new Map([['a', 30]]),
    },
  )
  const written = css.match(/transform:[^;}]*/g)!
  expect(written.length).toBeGreaterThan(5)
  for (const t of written) expect(t).toMatch(/^transform:rotate\(30deg\) /)
})
