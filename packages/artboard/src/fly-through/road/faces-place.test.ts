// SPDX-License-Identifier: Apache-2.0
// Where the edit mode's billboards ahead stand (docs/spec/fly-through.md, 3.3, Billboards).
import { describe, expect, it } from 'vitest'
import type { RoadFlyThrough } from '../../types-fly-through'
import { flyThroughTrack } from '../track'
import { REST_DISTANCE, UNIT_HEIGHT } from './camera'
import { faceRects, roadFloor } from './paint'
// every theme, as the app's kind loader gives the editor (../load)
import './themes'

const refs = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }))
const size = { width: 1920, height: 1080 }

describe('billboards ahead in edit mode', () => {
  it('in edit mode the billboards ahead stand on the road, scaled by distance, the nearer in front', () => {
    const flyThrough: RoadFlyThrough = { kind: 'road', theme: 'neon' }
    const track = flyThroughTrack(flyThrough, refs, size)
    // the neon grid tunnel's floor: half its height below the camera
    expect(roadFloor(flyThrough)).toBe(-1250)
    const rects = faceRects(flyThrough, track, 0, size.width, size.height, false)
    // farthest first, so the nearer is drawn over it
    expect(rects.map((r) => r.index)).toEqual([3, 2, 1])
    for (const r of rects) {
      const ahead = track.stops[r.index]!.at
      const s = REST_DISTANCE / (ahead + REST_DISTANCE)
      // a frame-sized board scaled by its distance, its bottom edge on the floor at its z
      expect(r.w).toBeCloseTo(size.width * s)
      expect(r.h).toBeCloseTo(size.height * s)
      expect(r.y + r.h).toBeCloseTo(size.height / 2 + 1250 * s * (size.height / UNIT_HEIGHT))
    }
    // the farther stands higher up the road, below the horizon, and smaller
    const [far, , near] = rects
    expect(far!.y + far!.h).toBeLessThan(near!.y + near!.h)
    expect(far!.y + far!.h).toBeGreaterThan(size.height / 2)
    expect(far!.w).toBeLessThan(near!.w)
  })

  it('a theme without a flat floor stands its billboards on the frame’s bottom at rest', () => {
    expect(roadFloor({ kind: 'road', theme: 'night' })).toBe(-UNIT_HEIGHT / 2)
    expect(roadFloor({ kind: 'road', theme: 'sunset' })).toBe(-520)
  })
})
