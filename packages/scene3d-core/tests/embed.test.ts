// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { fitCamera, orbitEye, posterKeyOf, posterSize } from '../src/embed'

describe('embed', () => {
  it('the embed camera frames the bounds and keys the poster by camera and aspect', () => {
    const camera = fitCamera({ center: [1, 2, 3], radius: 2 }, 4 / 3, 'front')
    expect(camera).toMatchObject({ azimuth: 0, elevation: 0, fov: 45, target: [1, 2, 3] })
    const eye = orbitEye(camera)
    expect(eye[0]).toBeCloseTo(1)
    expect(eye[2] - 3).toBeCloseTo(camera.distance)
    expect(camera.distance).toBeCloseTo((2 / Math.sin((22.5 * Math.PI) / 180)) * 1.1)
    expect(posterKeyOf(camera, 4 / 3)).not.toBe(posterKeyOf(camera, 1))
    expect(posterKeyOf(camera, 4 / 3)).toBe(posterKeyOf({ ...camera }, 4 / 3))
    expect(posterSize({ width: 480, height: 360 })).toEqual({ width: 960, height: 720 })
    expect(posterSize({ width: 4000, height: 1000 })).toEqual({ width: 2048, height: 512 })
  })
})
