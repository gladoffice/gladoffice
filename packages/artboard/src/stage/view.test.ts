// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { apply, invertAffine, mul } from '@gladoffice/scene3d-core/mat4'
import { REST_DISTANCE, ROAD_FOV, roadPlanes, unitPx } from './road/camera'
import { stageTrack } from './track'
import { cssMatrix3d, placeMatrix, planeCss, viewMatrix } from './view'

const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 6))

/** a CSS transform's matrix, translate3d and matrix3d only (what these tests produce) */
function cssToMatrix(css: string): number[] {
  if (css === 'none') return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  const m3 = /^matrix3d\((.*)\)$/.exec(css)
  if (m3) return m3[1]!.split(',').map(Number)
  const t = /^translate3d\(([-\d.]+)px, ([-\d.]+)px, ([-\d.]+)px\)$/.exec(css)!
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, +t[1]!, +t[2]!, +t[3]!, 1]
}

describe('stage view', () => {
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

  it("a straight road's planes are the same through the shared view", () => {
    const frame = { width: 960, height: 540 }
    const track = stageTrack(
      { kind: 'road', theme: 'neon' },
      [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
      frame,
    )
    const k = unitPx(track)
    for (const t of [0, 0.25, 0.5, 1.5]) {
      const camZ = -t * 3000 + REST_DISTANCE
      const view = viewMatrix([0, 0, camZ], [0, 0, camZ - REST_DISTANCE])
      for (const shot of roadPlanes(track, t)) {
        const plane = placeMatrix({ at: [0, 0, -track.stops[shot.index]!.at] })
        const ours = planeCss(view, plane, frame, ROAD_FOV, k)
        close(cssToMatrix(ours.transform), cssToMatrix(shot.transform))
      }
    }
  })

  it('the identity is none', () => {
    expect(cssMatrix3d([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])).toBe('none')
  })
})
