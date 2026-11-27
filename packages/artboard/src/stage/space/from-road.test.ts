// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { RoadStage } from '../../types-stage'
import { apply } from '@gladoffice/scene3d-core/mat4'
import { roadPlanes, rememberStage } from '../road/camera'
import { sceneField } from '../road/scene'
import { stageTrack } from '../track'
import { spaceOfRoad } from './from-road'
import { spaceField } from './paint'
import { spacePlanes } from './planes'

const frame = { width: 1280, height: 720 }
const road: RoadStage = {
  kind: 'road',
  theme: 'neon',
  stops: { b: { bend: -0.4, gap: 2400 }, c: { bend: 0.6 }, d: { bend: 0.1, gap: 5200 } },
}
const refs = ['a', 'b', 'c', 'd'].map((id) => ({ id }))

/** where a plane's corner lands on the frame, its transform as CSS draws it (origin the centre) */
function project(transform: string, perspective: number | undefined, [x, y]: [number, number]) {
  let p = perspective
  let rest = transform
  const lead = /^perspective\(([\d.]+)px\) /.exec(rest)
  if (lead) {
    p = Number(lead[1])
    rest = rest.slice(lead[0].length)
  }
  const fns = [...rest.matchAll(/(\w+)\(([^)]*)\)/g)].map((m) => [m[1]!, m[2]!.split(',')] as const)
  let point: [number, number, number] = [x, y, 0]
  for (let i = fns.length - 1; i >= 0; i--) {
    const [name, raw] = fns[i]!
    const n = raw.map((v) => parseFloat(v))
    if (name === 'matrix3d') point = apply(n, point)
    else if (name === 'translate3d') point = [point[0] + n[0]!, point[1] + n[1]!, point[2] + n[2]!]
    else if (name === 'translateZ') point = [point[0], point[1], point[2] + n[0]!]
    else if (name === 'rotateY') {
      const a = (n[0]! * Math.PI) / 180
      point = [
        point[0] * Math.cos(a) + point[2] * Math.sin(a),
        point[1],
        -point[0] * Math.sin(a) + point[2] * Math.cos(a),
      ]
    }
  }
  const k = p! / (p! - point[2])
  return [point[0] * k, point[1] * k]
}

describe('a road through the space engine', () => {
  it('a road maps to a space whose planes and camera equal the road’s', () => {
    const track = stageTrack(road, refs, frame)
    rememberStage(track, road)
    const { stage, track: mapped } = spaceOfRoad(road, track)
    const roadP = frame.height / (2 * Math.tan((21 * Math.PI) / 180))
    for (const t of [0, 0.2, 0.5, 0.8, 1, 1.35, 2.5, 3]) {
      const ours = spacePlanes(mapped, t, stage)
      const theirs = roadPlanes(track, t, road)
      expect(ours.map((s) => s.index).sort()).toEqual(theirs.map((s) => s.index).sort())
      for (const shot of theirs) {
        const mine = ours.find((s) => s.index === shot.index)!
        expect(mine.opacity).toBeCloseTo(shot.opacity, 3)
        for (const corner of [
          [-640, -360],
          [640, 360],
        ] as [number, number][]) {
          const [x1, y1] = project(shot.transform, roadP, corner)
          const [x2, y2] = project(mine.transform, undefined, corner)
          expect(x2).toBeCloseTo(x1!, 0)
          expect(y2).toBeCloseTo(y1!, 0)
        }
      }
      // the scenery's camera is the road's
      const a = sceneField(road, track, t).camera!
      const b = spaceField(stage, mapped, t)!.camera!
      for (const key of ['x', 'y', 'z', 'tx', 'ty', 'tz', 'fov'] as const)
        expect(b[key] ?? 0).toBeCloseTo(a[key] ?? 0, 3)
    }
  })
})
