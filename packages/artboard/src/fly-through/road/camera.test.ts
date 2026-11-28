// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { RoadFlyThrough } from '../../types-fly-through'
import { flyThroughTrack } from '../track'
import { billboards, fieldCamera, MAX_YAW, REST_DISTANCE, unitPx } from './camera'
import { cameraAt, roadPlanes } from './space'

/** a plane's matrix3d after its perspective (the identity for `translateZ(0px)`) */
const matrixOf = (transform: string) => {
  const m = /matrix3d\(([^)]*)\)/.exec(transform)
  return m ? m[1]!.split(',').map(Number) : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
}

const FRAME = { width: 1920, height: 1080 }
const flyThrough = (bends: number[], gaps: number[] = []): RoadFlyThrough => ({
  kind: 'road',
  theme: 'neon',
  stops: Object.fromEntries(
    bends.map((bend, i) => [`s${i}`, { bend, ...(gaps[i] ? { gap: gaps[i] } : {}) }]),
  ),
})
const trackOf = (s: RoadFlyThrough, n = Object.keys(s.stops ?? {}).length, frame = FRAME) =>
  flyThroughTrack(
    s,
    Array.from({ length: n }, (_, i) => ({ id: `s${i}` })),
    frame,
  )

describe('depth road camera', () => {
  it('at rest the camera stands where the billboard fills the frame', () => {
    // D = height / (2 tan 21°): a frame-sized plane D in front of a 42° camera fills it
    expect(REST_DISTANCE).toBeCloseTo(1080 / (2 * Math.tan((21 * Math.PI) / 180)), 6)
    const s = flyThrough([0, 0.5, -1])
    const track = trackOf(s)
    const boards = billboards(track)
    expect(boards.map((b) => b.z)).toEqual([0, -3000, -6000])
    // the road's half width is the frame's width in units (1920 at 16:9)
    expect(boards.map((b) => b.x)).toEqual([0, 960, -1920])
    for (let i = 0; i < 3; i++) {
      const cam = cameraAt(track, i)
      expect(cam.x).toBeCloseTo(boards[i]!.x, 9)
      expect(cam.z).toBeCloseTo(boards[i]!.z + REST_DISTANCE, 9)
      expect(cam.yaw).toBe(0)
      // only the stop itself shows, untransformed and opaque
      const planes = roadPlanes(track, i)
      expect(planes).toMatchObject([{ index: i, opacity: 1 }])
      expect(planes[0]!.transform).toMatch(/^perspective\(1406\.\d+px\) translateZ\(0px\)$/)
    }
    // a 540 px high frame: the same road in units, half the pixels
    const small = trackOf(s, 3, { width: 960, height: 540 })
    expect(unitPx(small)).toBe(0.5)
    expect(billboards(small)[1]!.x).toBe(960)
    // RoadFlyThrough.width overrides the half width
    expect(billboards(track, { ...s, width: 1000 })[1]!.x).toBe(500)
  })

  it('the camera flies along a smooth curve through the bends', () => {
    const track = trackOf(flyThrough([0, 1, -0.5, 0.25], [0, 3000, 1500, 4000]))
    const n = track.stops.length - 1
    const step = 0.0005
    let prevSlope: number | null = null
    let maxKink = 0
    for (let t = step; t < n - step; t += step) {
      const a = cameraAt(track, t - step)
      const b = cameraAt(track, t + step)
      // x against the distance travelled: its slope never jumps (C1, through the stops too)
      const slope = (b.x - a.x) / (a.z - b.z)
      if (prevSlope !== null) maxKink = Math.max(maxKink, Math.abs(slope - prevSlope))
      prevSlope = slope
      const cam = cameraAt(track, t)
      expect(Math.abs(cam.yaw)).toBeLessThanOrEqual(MAX_YAW + 1e-9)
      // it turns towards where the road goes
      if (Math.abs(slope) > 0.05 && Math.abs(cam.yaw) > 0.01)
        expect(Math.sign(cam.yaw)).toBe(Math.sign(slope))
    }
    expect(maxKink).toBeLessThan(0.01)
    // passes through each stop's x and travels forward (−z) all the way
    for (let i = 0; i <= n; i++)
      expect(cameraAt(track, i).x).toBeCloseTo(billboards(track)[i]!.x, 6)
    expect(cameraAt(track, 0.5).z).toBeLessThan(cameraAt(track, 0.25).z)
    // a sharp bend is held to the yaw limit
    const sharp = trackOf(flyThrough([-1, 1], [0, 600]))
    expect(Math.abs(cameraAt(sharp, 0.5).yaw)).toBeCloseTo(MAX_YAW, 6)
    // before the first stop and past the last, the camera stands at them
    expect(cameraAt(track, -1)).toEqual(cameraAt(track, 0))
    expect(cameraAt(track, 9)).toEqual(cameraAt(track, n))
  })

  it("a stop's rise lifts its billboard and the camera's path", () => {
    const s: RoadFlyThrough = {
      kind: 'road',
      theme: 'neon',
      stops: { s1: { bend: 0.5, rise: 900 }, s2: { gap: 1800, rise: -300 } },
    }
    const track = trackOf(s, 3)
    for (const [i, rise] of [0, 900, -300].entries()) {
      expect(cameraAt(track, i).y).toBe(rise)
      expect(roadPlanes(track, i)).toEqual([
        { index: i, opacity: 1, transform: 'perspective(1406.75px) translateZ(0px)', z: 1 },
      ])
    }

    const halfway = cameraAt(track, 0.5)
    expect(halfway.y).toBeGreaterThan(0)
    expect(halfway.y).toBeLessThan(900)
    const arriving = roadPlanes(track, 0.5).find((p) => p.index === 1)!
    expect(matrixOf(arriving.transform)[13]).toBeCloseTo(halfway.y - 900, 2)

    const at = cameraAt(track, 1)
    const before = cameraAt(track, 1 - 0.00001)
    const after = cameraAt(track, 1 + 0.00001)
    expect((at.y - before.y) / (before.z - at.z)).toBeCloseTo(
      (after.y - at.y) / (at.z - after.z),
      4,
    )
  })

  it('billboards ahead fade with distance and a passed one fades before the camera reaches it', () => {
    const track = trackOf(flyThrough([0, 0, 0, 0, 0, 0]))
    const at = (t: number) => new Map(roadPlanes(track, t).map((p) => [p.index, p]))
    // mid-flight: the one left behind, the arriving one and at most two more ahead
    const mid = at(0.2)
    expect([...mid.keys()].sort()).toEqual([0, 1, 2, 3])
    expect(mid.get(1)!.opacity).toBeGreaterThan(mid.get(2)!.opacity)
    expect(mid.get(2)!.opacity).toBeGreaterThan(mid.get(3)!.opacity)
    // nearer is in front
    expect(mid.get(0)!.z).toBeGreaterThan(mid.get(1)!.z)
    // each is placed at its depth: −(at − travelled), in frame px
    expect(matrixOf(mid.get(2)!.transform)[14]).toBeCloseTo(-5400, 3)
    // the passed one is gone before the camera reaches its plane (D past its stop)
    const reach = REST_DISTANCE / 3000
    for (let t = 0; t < 1; t += 0.01) {
      const p = at(t).get(0)
      if (t >= reach * 0.999) expect(p?.opacity ?? 0).toBe(0)
    }
    expect(at(0.05).get(0)!.opacity).toBeGreaterThan(0.5)
    // opacities move without jumps through a whole flight and over a stop
    let prev = at(0)
    for (let t = 0.005; t <= 2; t += 0.005) {
      const next = at(t)
      for (const i of new Set([...prev.keys(), ...next.keys()]))
        expect(Math.abs((next.get(i)?.opacity ?? 0) - (prev.get(i)?.opacity ?? 0))).toBeLessThan(
          0.08,
        )
      prev = next
    }
    // never more than three ahead
    for (let t = 0; t <= 5; t += 0.1)
      expect(roadPlanes(track, t).filter((p) => p.index > t).length).toBeLessThanOrEqual(3)
    // a turning camera turns the planes about itself
    const bent = trackOf(flyThrough([0, 1]))
    expect(Math.abs(matrixOf(roadPlanes(bent, 0.5)[0]!.transform)[8]!)).toBeGreaterThan(0.01)
  })

  it("the light field's camera follows the road's", () => {
    const track = trackOf(flyThrough([0, 1, -1]))
    for (const t of [0, 0.4, 1, 1.7, 2]) {
      const cam = cameraAt(track, t)
      const f = fieldCamera(cam)
      expect(f.x).toBe(cam.x)
      expect(f.y).toBe(0)
      expect(f.z).toBe(cam.z)
      expect(f.fov).toBe(42)
      // looking along the yaw, the rest distance ahead
      const yaw = (cam.yaw * Math.PI) / 180
      expect(f.tx! - f.x!).toBeCloseTo(REST_DISTANCE * Math.sin(yaw), 6)
      expect(f.tz! - f.z!).toBeCloseTo(-REST_DISTANCE * Math.cos(yaw), 6)
    }
    // at the first stop it is the light field's default camera (0, 0, ≈1400 looking at 0)
    const first = fieldCamera(cameraAt(track, 0))
    expect(first.z).toBeCloseTo(1407, 0)
    expect(first.tz).toBeCloseTo(0, 9)
  })
})
