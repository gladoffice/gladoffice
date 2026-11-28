// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { SpaceFlyThrough } from '../../types-fly-through'
import { flyThroughTrack } from '../track'
import { spaceShot } from './planes'
import { surfaceDir } from './resolve'

const frame = { width: 1920, height: 1080 }
const earth = { id: 'e', body: 'earth', pose: { at: [0, 0, -5000] as [number, number, number] } }
const R = 540
const flyThrough: SpaceFlyThrough = {
  kind: 'space',
  objects: [earth],
  stops: {
    a: {},
    ny: { globe: { lat: 40.71, lon: -74.01, name: 'New York' } },
    paris: { globe: { lat: 48.86, lon: 2.35, name: 'Paris', alt: 200 } },
  },
}
const refs = ['a', 'ny', 'paris'].map((id) => ({ id }))
const dist = (p: number[], c: number[]) => Math.hypot(...p.map((v, k) => v - c[k]!))

describe('globe stops', () => {
  it('a city stop puts the camera over its latitude and longitude', () => {
    const track = flyThroughTrack(flyThrough, refs, frame)
    const { camera } = spaceShot(track, 2, flyThrough)
    const dir = surfaceDir(48.86, 2.35)
    const c = earth.pose.at
    // the eye straight above Paris at 200 units, looking at the surface point
    expect(dist(camera.eye, c)).toBeCloseTo(R + 200, 4)
    camera.target.forEach((v, k) => expect(v).toBeCloseTo(c[k]! + dir[k]! * R, 4))
    // Paris is east of Greenwich: towards −z on the globe
    expect(dir[2]).toBeLessThan(0)
  })

  it('a globe flight follows a great circle above the surface', () => {
    const track = flyThroughTrack(flyThrough, refs, frame)
    for (let u = 0; u <= 1; u += 0.1) {
      const { camera } = spaceShot(track, 1 + u, flyThrough)
      const height = dist(camera.eye, earth.pose.at) - R
      expect(height).toBeGreaterThanOrEqual(199.9)
      // it looks down at the surface
      expect(dist(camera.target, earth.pose.at)).toBeCloseTo(R, 4)
    }
    // raised in the middle
    const mid = dist(spaceShot(track, 1.5, flyThrough).camera.eye, earth.pose.at) - R
    expect(mid).toBeGreaterThan(0.6 * R)
  })

  it('without an Earth a city stop frames its board', () => {
    const bare: SpaceFlyThrough = { ...flyThrough, objects: undefined }
    const track = flyThroughTrack(bare, refs, frame)
    const { stops } = spaceShot(track, 0, bare)
    expect(stops[1]!.orbit).toBeUndefined()
    expect(dist(stops[1]!.view.eye, stops[1]!.board.at)).toBeCloseTo(1406.9, 0)
  })
})
