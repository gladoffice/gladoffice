// SPDX-License-Identifier: Apache-2.0
// A pose as the object's place in the scene (docs/spec/slides-stage.md, 3.2).
import { describe, expect, it } from 'vitest'
import { orbitEye } from '@gladoffice/scene3d-core/embed'
import type { ModelStage } from '../../types-stage'
import { designPlace, onSphere, poseKey, poseMatrix, STAGE_CAMERA, stageElement } from './pose'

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

  it("places a website's design frame as its page places its content", () => {
    // slides-stage.md, 2.5, Breakpoints (owner report, 2026-11-27: the chair off its floor)
    const design = { width: 1440, height: 900 }
    // a page laid out by CSS: its content at most the design's width, centred
    expect(designPlace({ width: 1920, height: 1080 }, { ...design, responsive: true })).toEqual({
      x: 240,
      y: 0,
      scale: 1,
    })
    expect(designPlace({ width: 1100, height: 800 }, { ...design, responsive: true })).toEqual({
      x: 0,
      y: 0,
      scale: 1100 / 1440,
    })
    // a scaled page fills the width
    expect(designPlace({ width: 1920, height: 1080 }, design)).toEqual({
      x: 0,
      y: 0,
      scale: 1920 / 1440,
    })
    // the object is drawn in that frame as in the design's: the picture scales, its shape stays
    const pose = { x: 1064, y: 427, size: 650, rx: 24, ry: -40, rz: -17 }
    const m = poseMatrix(stage, pose, design)
    const on = (w: number, h: number) => {
      const f = h / 2 / Math.tan((15 * Math.PI) / 180)
      const at = ([x, y, z]: number[]) => [w / 2 + (f * x!) / -z!, h / 2 - (f * y!) / -z!]
      return [stage.bounds.center, [3, 2, 3], [1, 4, 3]].map((p) => at(apply(m, p)))
    }
    const full = on(1440, 900)
    const small = on(1100, (1100 / 1440) * 900)
    for (const [i, point] of small.entries())
      for (const k of [0, 1]) expect(point[k]!).toBeCloseTo(full[i]![k]! * (1100 / 1440), 6)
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
