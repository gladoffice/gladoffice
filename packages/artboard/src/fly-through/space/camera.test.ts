// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { SpaceFlyThrough, FlyThroughStop } from '../../types-fly-through'
import { REST_DISTANCE } from '../road/camera'
import { jumpTrack, flyThroughTrack } from '../track'
import { apply } from '@gladoffice/scene3d-core/mat4'
import { placeMatrix, viewMatrix } from '../view'
import { pathLengths, spaceCameraAt } from './path'
import { rememberSpace, spacePlanes, spaceShot } from './planes'
import { BOARD_GAP, resolveSpace } from './resolve'

const frame = { width: 1920, height: 1080 }
const space = (stops: Record<string, FlyThroughStop> = {}, extra: Partial<SpaceFlyThrough> = {}) =>
  ({ kind: 'space', stops, ...extra }) as SpaceFlyThrough
const refs = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `s${i}` }))
const close = (a: readonly number[], b: readonly number[], digits = 6) =>
  a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, digits))

describe('space boards and views', () => {
  it('a space stop without a board stands 3000 units ahead of the previous board', () => {
    const stops = resolveSpace([{}, { board: { at: [500, 0, -200], turn: [0, 90, 0] } }, {}])
    close(stops[0]!.board.at, [0, 0, 0])
    // the second board faces +x (turned 90° about y): its forward (−z turned) is −x
    close(stops[2]!.board.at, [500 - BOARD_GAP, 0, -200])
    expect(stops[2]!.board.turn).toEqual([0, 90, 0])
  })

  it('a stop without a view frames its board: at rest the board fills the frame', () => {
    const [stop] = resolveSpace([{ board: { at: [100, 200, -300], turn: [0, 0, 0], scale: 2 } }])
    close(stop!.view.eye, [100, 200, -300 + 2 * REST_DISTANCE])
    const track = flyThroughTrack(space({ s0: { board: stop!.board } }), refs(1), frame)
    const [plane] = spacePlanes(track, 0)
    // a board twice the frame's size seen from twice as far: the frame exactly
    expect(plane!.transform).toMatch(/^perspective\(1406\.\d+px\) /)
    const p = Number(/^perspective\(([\d.]+)px\)/.exec(plane!.transform)![1])
    const m = plane!.transform.replace(/^perspective\([^)]*\) /, '')
    const n = m.slice('matrix3d('.length, -1).split(',').map(Number)
    // each corner of the frame-sized plane lands on the frame's corner
    for (const corner of [
      [-960, -540, 0],
      [960, 540, 0],
    ] as [number, number, number][]) {
      const [x, y, z] = apply(n, corner)
      close([(x * p) / (p - z), (y * p) / (p - z)], corner.slice(0, 2), 2)
    }
  })

  it('the camera path is smooth through the stops and stops at each', () => {
    const stops = resolveSpace([
      {},
      { board: { at: [2000, 500, -3000], turn: [0, -30, 0] } },
      { board: { at: [0, 0, -6000] } },
    ])
    const at = pathLengths(stops)
    for (const [i, s] of stops.entries()) close(spaceCameraAt(stops, at, i).eye, s.view.eye)
    // the velocity on either side of the middle stop has the same direction
    const e = 1e-4
    const before = spaceCameraAt(stops, at, 1 - e).eye
    const mid = spaceCameraAt(stops, at, 1).eye
    const after = spaceCameraAt(stops, at, 1 + e).eye
    const v1 = mid.map((v, k) => (v - before[k]!) / e)
    const v2 = after.map((v, k) => (v - mid[k]!) / e)
    const unit = (v: number[]) => v.map((x) => x / Math.hypot(...v))
    close(unit(v1), unit(v2), 2)
  })

  it('planes show every board in front within range (all), the model rule (fade)', () => {
    const stops = { s0: {}, s1: {}, s2: {} }
    const track = flyThroughTrack(space(stops), refs(3), frame)
    // at rest at the first stop the boards ahead stand behind it, smaller, the nearest in front
    const shots = spacePlanes(track, 0)
    expect(shots.map((s) => s.index)).toEqual([2, 1, 0])
    expect(shots.at(-1)!.z).toBeGreaterThan(shots[0]!.z)
    const fade = flyThroughTrack(space(stops), refs(3), frame)
    rememberSpace(fade, space(stops, { show: 'fade' }))
    expect(spacePlanes(fade, 0).map((s) => s.index)).toEqual([0])
    const mid = spacePlanes(fade, 0.5)
    expect(mid.every((s) => s.opacity === 0 || s.opacity < 1)).toBe(true)
  })

  it('a space jump flies straight between the two views and rises on a long one', () => {
    const track = flyThroughTrack(space(), refs(4), frame)
    const jump = jumpTrack(track, 0, 3)
    const mid = spaceShot(jump, 1.5).camera
    // halfway between the eyes (z 1407 and −7593), backed away and up by 0.35 × 9000
    close(mid.eye, [0, 1575, (REST_DISTANCE - 9000 + REST_DISTANCE) / 2 + 3150], 3)
    close(mid.target, [0, 0, -4500], 6)
    // the ends are the two stops' views; the driver's path through b and c never rises
    close(spaceShot(jump, 0).camera.eye, [0, 0, REST_DISTANCE])
    close(spaceShot(jump, 3).camera.eye, [0, 0, -9000 + REST_DISTANCE])
    expect(spaceShot(track, 1.5).camera.eye[1]).toBeCloseTo(0)
    // the planes keep the leaving and the arriving boards, by their own indices
    const shown = spacePlanes(jump, 1.5).map((p) => p.index)
    expect(shown).toEqual(expect.arrayContaining([3]))
  })

  it('a space camera stop shows no board and frames the overview without a view', () => {
    const stops = resolveSpace([{}, { camera: true }, {}])
    // the boards: 0 and −3000 (the camera stop takes no place in the row)
    close(stops[2]!.board.at, [0, 0, -BOARD_GAP])
    const view = stops[1]!.view
    close(view.target, [0, 0, -BOARD_GAP / 2])
    // above the boards' front, far enough to see both
    expect(view.eye[1]).toBeGreaterThan(0)
    expect(view.eye[2]).toBeGreaterThan(REST_DISTANCE)
    const track = flyThroughTrack(space({ s1: { camera: true } }), refs(3), frame)
    expect(
      spacePlanes(track, 1)
        .map((p) => p.index)
        .sort(),
    ).toEqual([0, 2])
    // its own view is kept, still without a board
    const own = resolveSpace([{}, { camera: true, view: { eye: [1, 2, 3], target: [0, 0, 0] } }])
    close(own[1]!.view.eye, [1, 2, 3])
    expect(own[1]!.camera).toBe(true)
  })

  it('a board behind the camera or turned away does not show', () => {
    const track = flyThroughTrack(
      space({
        s0: {},
        s1: { board: { at: [0, 0, 5000] } },
        s2: { board: { at: [0, 0, -3000], turn: [0, 180, 0] } },
      }),
      refs(3),
      frame,
    )
    expect(spacePlanes(track, 0).map((s) => s.index)).toEqual([0])
  })

  it('the shot sees the target straight ahead', () => {
    const track = flyThroughTrack(
      space({ s0: {}, s1: { board: { at: [800, 300, -2500], turn: [20, 40, 0] } } }),
      refs(2),
      frame,
    )
    const { camera, view } = spaceShot(track, 0.4)
    close(apply(view, camera.target).slice(0, 2), [0, 0])
    expect(
      apply(
        viewMatrix(camera.eye, camera.target),
        apply(placeMatrix({ at: camera.target }), [0, 0, 0]),
      )[2],
    ).toBeLessThan(0)
  })
})
