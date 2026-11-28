// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { apply, invertAffine, mul } from '@gladoffice/scene3d-core/mat4'
import { REST_DISTANCE, ROAD_FOV } from './road/camera'
import { cssMatrix3d, placeMatrix, planeCss, viewMatrix } from './view'

const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 6))

describe('fly-through view', () => {
  it('a placement turns X then Y then Z, scales and moves; the affine inverse undoes it', () => {
    const m = placeMatrix({ at: [10, -20, 30], turn: [30, 45, 60], scale: 2 })
    close(mul(invertAffine(m), m), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
    // a turn of 90 about y takes +x to −z
    close(apply(placeMatrix({ at: [0, 0, 0], turn: [0, 90, 0] }), [1, 0, 0]), [0, 0, -1])
  })

  it('the view matrix puts the target straight ahead of the camera', () => {
    const view = viewMatrix([100, 50, 400], [-30, 20, -200])
    const ahead = apply(view, [-30, 20, -200])
    close(ahead.slice(0, 2), [0, 0])
    expect(ahead[2]).toBeLessThan(0)
    // straight down still has a view
    close(apply(viewMatrix([0, 500, 0], [0, 0, 0]), [0, 0, 0]).slice(0, 2), [0, 0])
  })

  it('a plane the camera frames at the rest distance shows as it is', () => {
    const frame = { width: 1920, height: 1080 }
    const view = viewMatrix([0, 0, REST_DISTANCE], [0, 0, 0])
    const shot = planeCss(view, placeMatrix({ at: [0, 0, 0] }), frame, ROAD_FOV, 1)
    expect(shot.transform).toBe('none')
    expect(shot.depth).toBeCloseTo(REST_DISTANCE, 6)
  })

  it('the identity is none', () => {
    expect(cssMatrix3d([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])).toBe('none')
  })
})
