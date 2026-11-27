// SPDX-License-Identifier: Apache-2.0
// A pose as the object's place in the scene (docs/spec/slides-stage.md, 3.2).
import { describe, expect, it } from 'vitest'
import { orbitEye } from '@gladoffice/scene3d-core/embed'
import type { ModelStage } from '../../types-stage'
import { onSphere, poseKey, poseMatrix, STAGE_CAMERA, stageElement } from './pose'

const frame = { width: 1600, height: 900 }
const stage: ModelStage = {
  kind: 'model',
  src: 'data:model/gltf-binary;base64,AAAA',
  bounds: { center: [1, 2, 3], radius: 2 },
}
const apply = (m: number[], [x, y, z]: number[]) =>
  [0, 1, 2].map((r) => m[r]! * x! + m[4 + r]! * y! + m[8 + r]! * z! + m[12 + r]!)
/** a scene point on the frame, px, with the stage's camera */
const project = ([x, y, z]: number[]) => {
  const f = frame.height / 2 / Math.tan((15 * Math.PI) / 180)
  return [frame.width / 2 + (f * x!) / -z!, frame.height / 2 - (f * y!) / -z!]
}

describe('a pose in the scene', () => {
  it('puts the sphere centre on the frame at x, y with its outline size wide', () => {
    expect(orbitEye(STAGE_CAMERA).map((v) => Math.abs(v))).toEqual([0, 0, 0])
    const pose = { x: 1200, y: 300, size: 400, rx: 0, ry: 0, rz: 0 }
    const m = poseMatrix(stage, pose, frame)
    const centre = apply(m, stage.bounds.center)
    const [sx, sy] = project(centre)
    expect(sx).toBeCloseTo(1200, 1)
    expect(sy).toBeCloseTo(300, 1)
    // the sphere is 1 m in the scene, at the depth where its outline is 200 px from its centre
    const d = -centre[2]!
    const f = frame.height / 2 / Math.tan((15 * Math.PI) / 180)
    expect(f / Math.sqrt(d * d - 1)).toBeCloseTo(200, 0)
    // turned 90° about the vertical, the model's +x points away from the camera
    const turned = poseMatrix(stage, { ...pose, ry: 90 }, frame)
    const tip = apply(turned, [3, 2, 3])
    const c = apply(turned, stage.bounds.center)
    expect(tip[2]! - c[2]!).toBeCloseTo(-1, 3)
  })

  it("keeps a website's object in proportion at every viewport: placed by the height about the centre", () => {
    // poses in the design's px (1440 × 900), drawn on viewports of other sizes (slides-stage.md, 2.5)
    const design = { width: 1440, height: 900 }
    const pose = { x: 1064, y: 427, size: 650, rx: 24, ry: -40, rz: -17 }
    const m = poseMatrix(stage, pose, design)
    const shown = (view: { width: number; height: number }) => {
      const f = view.height / 2 / Math.tan((15 * Math.PI) / 180)
      const at = ([x, y, z]: number[]) => [
        view.width / 2 + (f * x!) / -z!,
        view.height / 2 - (f * y!) / -z!,
      ]
      const c = apply(m, stage.bounds.center)
      const [cx, cy] = at(c)
      // the outline's reach on each axis (a sphere: the same both ways at any aspect)
      const r = apply(m, [1 + 2, 2, 3])
      const u = apply(m, [1, 2 + 2, 3])
      const across = Math.hypot(at(r)[0]! - cx!, at(r)[1]! - cy!)
      const up = Math.hypot(at(u)[0]! - cx!, at(u)[1]! - cy!)
      return {
        cx: cx!,
        cy: cy!,
        size: (2 * Math.hypot(across, up)) / Math.SQRT2,
        aspect: across / up,
      }
    }
    const wide = shown(design)
    for (const view of [design, { width: 820, height: 900 }, { width: 390, height: 844 }]) {
      const k = view.height / design.height
      const s = shown(view)
      expect(s.cx).toBeCloseTo(view.width / 2 + (pose.x - design.width / 2) * k, 0)
      expect(s.cy).toBeCloseTo(view.height / 2 + (pose.y - design.height / 2) * k, 0)
      expect(s.size / wide.size).toBeCloseTo(k, 2)
      expect(Math.abs(s.aspect / wide.aspect - 1)).toBeLessThan(0.03)
    }
  })

  it('makes the object a frame-wide 3D model element named for Morph', () => {
    const pose = { x: 800, y: 450, size: 300, rx: 10, ry: 20, rz: 30 }
    const el = stageElement(stage, pose, frame, 'data:image/png;base64,AA')
    expect(el).toMatchObject({ name: '!!stage-object', x: 0, y: 0, width: 1600, height: 900 })
    expect(el.matrix).toEqual(poseMatrix(stage, pose, frame))
    expect((el.pptx as { transform: { rot: number[] } }).transform.rot).toEqual([
      600000, 1200000, 1800000,
    ])
    expect(onSphere(pose, 800, 600)).toBe(true)
    expect(onSphere(pose, 800, 601)).toBe(false)
    expect(poseKey(stage, pose, frame)).not.toBe(poseKey(stage, { ...pose, rz: 31 }, frame))
  })
})
