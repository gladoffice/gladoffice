// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
// The humanoid rig's rest and jump poses (docs/spec/svg-asset-library.md, 6 and 10): the jump
// motion's keys are the rig's poses, so an asset's own values play in them.
import { describe, expect, it } from 'vitest'
import { MOTIONS, RIGS } from './library'
import { cycleKeys } from './pose'

const rig = RIGS['humanoid-v1']!
const jump = MOTIONS['humanoid-v1']!.motions.jump!
const key = (time: number) => jump.keys.find((k) => k.time === time)!

/** the values the jump keys carried before they became poses: the move must not change a number */
const JUMP_VALUES: Record<number, Record<string, number>> = {
  300: {
    'thigh-l': -45,
    'thigh-r': -45,
    'shin-l': 80,
    'shin-r': 80,
    'foot-l': -35,
    'foot-r': -35,
    spine: 15,
    head: -6,
    'upper-arm-l': 40,
    'upper-arm-r': 40,
    'forearm-l': -20,
    'forearm-r': -20,
    'hips.y': 0.22,
  },
  450: {
    'thigh-l': 5,
    'thigh-r': 5,
    'shin-l': 5,
    'shin-r': 5,
    'foot-l': 35,
    'foot-r': 35,
    spine: 3,
    'upper-arm-l': -100,
    'upper-arm-r': -100,
    'forearm-l': -20,
    'forearm-r': -20,
    'hips.y': -0.05,
  },
  650: {
    'thigh-l': -35,
    'thigh-r': -35,
    'shin-l': 60,
    'shin-r': 60,
    'foot-l': 10,
    'foot-r': 10,
    'upper-arm-l': -130,
    'upper-arm-r': -130,
    'forearm-l': -20,
    'forearm-r': -20,
    'hips.y': -0.4,
  },
  1000: {
    'thigh-l': -40,
    'thigh-r': -40,
    'shin-l': 70,
    'shin-r': 70,
    'foot-l': -30,
    'foot-r': -30,
    spine: 12,
    head: -5,
    'upper-arm-l': 10,
    'upper-arm-r': 10,
    'forearm-l': -20,
    'forearm-r': -20,
    'hips.y': 0.18,
  },
}

describe('the humanoid rig', () => {
  it("the jump motion's keys are the rig's jump poses, and an asset's own values play in them", () => {
    const poses = { 300: 'jump-crouch', 450: 'jump-up', 650: 'jump-down', 1000: 'land' }
    for (const [time, id] of Object.entries(poses)) {
      expect(key(Number(time)).pose, id).toBe(id)
      expect(rig.poses[id]!.views, id).toEqual(['side', 'three-quarter'])
    }
    // the rest pose is the rig's too, for every view the idle motion has
    expect(rig.poses.idle!.views).toEqual(['side', 'front', 'three-quarter'])

    // no number moved with them
    const plain = cycleKeys(jump, rig, { view: 'side' })
    for (const [time, values] of Object.entries(JUMP_VALUES))
      expect(plain.find((k) => k.time === Number(time))!.values, time).toEqual(values)

    // an asset's own values override the pose bone by bone, as they do the walk's
    const own = cycleKeys(jump, rig, { view: 'side', poses: { 'jump-up': { 'thigh-l': -50 } } })
    const up = own.find((k) => k.time === 450)!.values
    expect(up['thigh-l']).toBe(-50)
    expect(up['thigh-r']).toBe(5)
    expect(own.find((k) => k.time === 300)!.values).toEqual(JUMP_VALUES[300])
  })
})
