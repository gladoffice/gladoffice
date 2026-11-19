// SPDX-License-Identifier: Apache-2.0
// A native pixel asset plays its first clip as hold opacity keyframes on its frame groups
// (docs/spec/svg-asset-library.md, 15 Hosts).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { assetElements } from '../media/svg-asset-native'
import type { GroupElement, Page } from '../types'
import { createPage } from '../utils/factory'
import { parseKeyframes } from './effects/keyframes'
import { samplePage } from './sample'

const COIN = readFileSync(
  resolve(process.cwd(), '../../tools/svg-assets/tests/fixtures/objects-pf-coin-pixel.svg'),
  'utf8',
)
const CTX = { width: 1920, height: 1080, seed: 'frames' }

/** each frame group's opacity at `t` ms, as every renderer shows it */
function shown(group: GroupElement, t: number): number[] {
  const page: Page = { ...createPage(), elements: [group] }
  const states = samplePage(page, t, CTX)
  return group.children.map((part) => {
    const st = states.get(part.id)
    // a step's opacity on a frame group is the frame's own (its base is 1), else it rests
    return st?.opacity !== undefined ? Math.round(st.opacity * st.base * 1000) / 1000 : part.opacity
  })
}

it('an animated pixel asset plays its first clip as hold opacity keyframes', () => {
  const { group } = assetElements(COIN, { width: 64 })
  const parts = group.children as GroupElement[]
  // one looping Custom motion step a frame, the clip's four slots at 8 fps: 500 ms
  for (const part of parts) {
    expect(part.animations).toHaveLength(1)
    const step = part.animations![0]!
    expect(step).toMatchObject({ effect: 'keyframes', trigger: 'loop', duration: 500 })
    const keys = parseKeyframes(step.params!.kf)
    expect(keys.at(-1)!.offset).toBe(1)
    expect(keys.slice(0, -1).every((k) => k.ease === 'steps(1)')).toBe(true)
  }
  // each slot shows its frame alone, held, and the loop starts again
  for (const [t, at] of [
    [10, 0],
    [130, 1],
    [240, 1],
    [260, 2],
    [400, 3],
    [520, 0],
    [640, 1],
  ] as const)
    expect(shown(group, t), `${t} ms`).toEqual([0, 1, 2, 3].map((i) => (i === at ? 1 : 0)))

  // a first clip that skips the first frame and repeats one: the first frame stays hidden,
  // a frame in no slot of it keeps no step
  const flip = COIN.replace(
    '"clips":{"spin":',
    '"clips":{"flip":["spin-3","spin-2","spin-3"],"spin":',
  )
  const other = assetElements(flip, { width: 64 }).group
  expect(other.children.map((p) => p.animations?.length ?? 0)).toEqual([1, 1, 1, 0])
  expect(other.children[1]!.animations![0]!.duration).toBe(375)
  for (const [t, at] of [
    [10, 2],
    [130, 1],
    [300, 2],
    [380, 2],
    [510, 1],
  ] as const)
    expect(shown(other, t), `${t} ms`).toEqual([0, 1, 2, 3].map((i) => (i === at ? 1 : 0)))
})
