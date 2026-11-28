// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { ModelFlyThrough } from '../../types-fly-through'
import { poseMatrix } from '../model/pose'
import { flyThroughTrack } from '../track'
import { spaceOfModel, worldPose } from './from-model'
import { objectMatrix } from './motion'
import { spacePlanes, spaceShot } from './planes'

const frame = { width: 1920, height: 1080 }
const model: ModelFlyThrough = {
  kind: 'model',
  src: 'data:model/gltf-binary;base64,AAAA',
  bounds: { center: [0.2, -0.4, 1.1], radius: 2.5 },
}

describe('a 3D object through the space engine', () => {
  it('a model maps to a space whose object poses equal the model’s', () => {
    for (const pose of [
      { x: 960, y: 540, size: 648, rx: 15, ry: -30, rz: 0 },
      { x: 300, y: 820, size: 220, rx: -40, ry: 125, rz: 30 },
    ]) {
      const moving = { ...pose, burst: 0, sx: 1, sy: 1 }
      const theirs = poseMatrix(model, pose, frame)
      const ours = objectMatrix(worldPose(model, moving, frame), model.bounds)
      // the same matrix, in thousandths of a metre
      ours.forEach((v, i) =>
        expect(v / (i % 4 === 3 ? 1 : 1000)).toBeCloseTo(theirs[i]! * (i % 4 === 3 ? 1 : 1), 6),
      )
    }
  })

  it('every stop is seen from the fixed camera and the slides fade across a move', () => {
    const refs = ['a', 'b'].map((id) => ({ id }))
    const track = flyThroughTrack(model, refs, frame)
    const { flyThrough, track: mapped } = spaceOfModel(model, track)
    const { camera } = spaceShot(mapped, 0.5, flyThrough)
    expect(camera.eye).toEqual([0, 0, 0])
    expect(camera.fov).toBe(30)
    expect(spacePlanes(mapped, 0, flyThrough).map((p) => p.index)).toEqual([0])
    const mid = spacePlanes(mapped, 0.5, flyThrough)
    expect(mid.every((p) => p.opacity < 1)).toBe(true)
  })
})
