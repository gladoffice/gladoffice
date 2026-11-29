// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { CanvasFlyThrough } from '../../types-fly-through'
import { flyThroughTrack } from '../track'
import { planeMatrix } from '../../export/video/fly-through-frames'
import { flyThroughPlanes } from '../../export/video/fly-through'
import { cameraAt, canvasBoards, canvasPlanes, canvasTransform, nodeMatrix } from './camera'
import { canvasNodes } from './paint'

const frame = { width: 1920, height: 1080 }
const refs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
const track = (flyThrough: CanvasFlyThrough) => flyThroughTrack(flyThrough, refs, frame)

describe('canvas camera', () => {
  it('a board without a place lies below the previous one, and the first fills the frame', () => {
    const flyThrough: CanvasFlyThrough = {
      kind: 'canvas',
      boards: { b: { x: 4000, y: 200, scale: 2 } },
    }
    const boards = canvasBoards(flyThrough, track(flyThrough))
    expect(boards[0]).toMatchObject({ x: 960, y: 540, rotation: 0, scale: 1 })
    expect(boards[1]).toMatchObject({ x: 4000, y: 200, scale: 2 })
    expect(boards[2]).toMatchObject({ x: 4000, y: 1550, rotation: 0, scale: 1 })
    // the track keeps the index as the stop's place
    expect(track(flyThrough).stops.map((s) => s.at)).toEqual([0, 1, 2])
  })

  it('a canvas camera stop draws no card, frames its box, and frames the overview without one', () => {
    const four = [...refs, { id: 'd' }]
    const flyThrough: CanvasFlyThrough = {
      kind: 'canvas',
      stops: { b: { camera: true }, d: { camera: true } },
      boards: { a: { x: 960, y: 540 }, c: { x: 2880, y: 1620 }, d: { x: 100, y: 200, scale: 0.5 } },
    }
    const tr = flyThroughTrack(flyThrough, four, frame)
    const boards = canvasBoards(flyThrough, tr)
    // b frames the overview of a and c: from (0, 0) to (3840, 2160), 5 % margin
    expect(boards[1]).toMatchObject({ x: 1920, y: 1080, rotation: 0, camera: true })
    expect(boards[1]!.scale).toBeCloseTo(2.1)
    // d frames its own box
    expect(boards[3]).toMatchObject({ x: 100, y: 200, scale: 0.5, camera: true })
    // at rest on b the camera shows the overview
    expect(cameraAt(flyThrough, tr, 1).zoom).toBeCloseTo(1 / 2.1)
    // no card, and no plane of its own: the two boards show
    expect(
      canvasNodes(flyThrough, tr)
        .filter((n) => n.card)
        .map((n) => n.card!.index),
    ).toEqual([0, 2])
    expect(
      canvasPlanes(tr, 1)
        .map((p) => p.index)
        .sort(),
    ).toEqual([0, 2])
  })

  it('boards after a camera stop lie below the last board', () => {
    const flyThrough: CanvasFlyThrough = {
      kind: 'canvas',
      stops: { b: { camera: true } },
      boards: { b: { x: 9000, y: 9000 } },
    }
    const boards = canvasBoards(flyThrough, track(flyThrough))
    expect(boards[2]).toMatchObject({ x: 960, y: 540 + 1350 })
  })

  it('at rest the camera frames the board: centre, turn and zoom', () => {
    const flyThrough: CanvasFlyThrough = {
      kind: 'canvas',
      boards: { b: { x: 3000, y: 900, rotation: 30, scale: 0.5 } },
    }
    const cam = cameraAt(flyThrough, track(flyThrough), 1)
    expect(cam).toMatchObject({ x: 3000, y: 900, rotation: 30, zoom: 2, tiltX: 0, tiltY: 0 })
    // the board's slide plane is untransformed at rest
    const [plane] = canvasPlanes(track(flyThrough), 1)
    expect(plane).toMatchObject({ index: 1, opacity: 1 })
    expect(nodeMatrix(cam, { x: 3000, y: 900, rotation: 30, scale: 0.5 }, frame, frame)).toEqual([
      expect.closeTo(1),
      expect.closeTo(0),
      expect.closeTo(0),
      expect.closeTo(1),
      expect.closeTo(0),
      expect.closeTo(0),
    ])
  })

  it('in flight the camera zooms out to show both boards and settles at the next', () => {
    const flyThrough: CanvasFlyThrough = { kind: 'canvas' }
    const tr = track(flyThrough)
    const mid = cameraAt(flyThrough, tr, 0.5)
    expect(mid.y).toBeCloseTo((540 + 1890) / 2)
    expect(mid.zoom).toBeLessThan(1)
    // both boards' centres are in view halfway
    const half = 1080 / 2 / mid.zoom
    expect(half).toBeGreaterThan((1890 - 540) / 2)
    expect(cameraAt(flyThrough, tr, 1)).toMatchObject({ x: 960, y: 1890, zoom: 1 })
  })

  it('the turn takes the shortest way', () => {
    const flyThrough: CanvasFlyThrough = {
      kind: 'canvas',
      boards: { a: { x: 0, y: 0, rotation: 170 }, b: { x: 0, y: 2000, rotation: -170 } },
    }
    const r = cameraAt(flyThrough, track(flyThrough), 0.5).rotation
    expect(Math.abs(Math.abs(r) - 180)).toBeLessThan(1e-6)
  })

  it('the plane leans only in flight and settles flat at the stop', () => {
    const flyThrough: CanvasFlyThrough = {
      kind: 'canvas',
      depth: { tilt: 12 },
      boards: { b: { x: 4000, y: 1890 } },
    }
    const tr = track(flyThrough)
    expect(cameraAt(flyThrough, tr, 0)).toMatchObject({ tiltX: 0, tiltY: 0 })
    expect(cameraAt(flyThrough, tr, 1)).toMatchObject({ tiltX: 0, tiltY: 0 })
    const mid = cameraAt(flyThrough, tr, 0.5)
    expect(mid.tiltX).toBeCloseTo(12)
    // it leans into the move: rightwards here
    expect(mid.tiltY).toBeCloseTo(6)
    // the light mode never leans
    expect(cameraAt(flyThrough, tr, 0.5, { light: true })).toMatchObject({ tiltX: 0, tiltY: 0 })
    // tiltAtRest keeps the lean at the stops
    const rest = { ...flyThrough, tiltAtRest: true }
    expect(cameraAt(rest, track(rest), 1).tiltX).toBeCloseTo(12)
    expect(cameraAt(rest, track(rest), 0.5).tiltX).toBeCloseTo(18)
  })

  it('a lifted decoration moves faster than the plane', () => {
    const flyThrough: CanvasFlyThrough = { kind: 'canvas', depth: {} }
    const tr = track(flyThrough)
    const at = (t: number, lift: number) =>
      nodeMatrix(
        cameraAt(flyThrough, tr, t),
        { x: 1500, y: 800, lift },
        { width: 100, height: 100 },
        frame,
      )
    const flat = at(0, 0)[5] - at(0.25, 0)[5]
    const raised = at(0, 300)[5] - at(0.25, 300)[5]
    expect(Math.abs(raised)).toBeGreaterThan(Math.abs(flat))
    // it looks bigger, and without depth the lift does nothing
    expect(at(0, 300)[0]).toBeGreaterThan(at(0, 0)[0])
    const flatFlyThrough: CanvasFlyThrough = { kind: 'canvas' }
    const cam = cameraAt(flatFlyThrough, track(flatFlyThrough), 0)
    const box = { width: 100, height: 100 }
    expect(nodeMatrix(cam, { x: 1500, y: 800, lift: 300 }, box, frame)).toEqual(
      nodeMatrix(cam, { x: 1500, y: 800 }, box, frame),
    )
  })

  it('the CSS transform and the 2D matrix agree, lean included', () => {
    const flyThrough: CanvasFlyThrough = {
      kind: 'canvas',
      depth: { tilt: 15 },
      boards: { b: { x: 3500, y: 2500, rotation: 20, scale: 1.5 } },
    }
    const tr = track(flyThrough)
    for (const t of [0, 0.3, 0.5, 0.8, 1]) {
      const cam = cameraAt(flyThrough, tr, t)
      const node = { x: 3500, y: 2500, rotation: 20, scale: 1.5 }
      const css = canvasTransform(cam, node, frame)
      const m = planeMatrix(css, frame.width, frame.height)
      const n = nodeMatrix(cam, node, frame, frame)
      // the CSS rounds to 1e-4: within a tenth of a pixel
      for (let i = 0; i < 6; i++) expect(n[i]).toBeCloseTo(m[i]!, i < 4 ? 3 : 1)
    }
  })

  it("a video's planes read the canvas through the video export's own loader and matrices", async () => {
    const flyThrough: CanvasFlyThrough = {
      kind: 'canvas',
      depth: { tilt: 12 },
      boards: { b: { x: 4000, y: 900, rotation: 10 } },
    }
    // a fresh track: the video's loader must remember the fly-through itself
    const vs = { flyThrough, track: flyThroughTrack(flyThrough, refs, frame) }
    const planes = await flyThroughPlanes(vs)
    const mid = planes(0.5)
    expect(mid.map((p) => p.index)).toEqual(expect.arrayContaining([0, 1]))
    for (const p of mid) {
      // every function the plane uses is one the video draws
      for (const [, fn] of p.transform.matchAll(/([a-zA-Z0-9]+)\(/g))
        expect(['perspective', 'rotateX', 'rotateY', 'translate3d', 'rotate', 'scale']).toContain(
          fn,
        )
      const m = planeMatrix(p.transform, frame.width, frame.height)
      expect(m.every(Number.isFinite)).toBe(true)
    }
    // at the next stop its board fills the frame
    const [rest] = planes(1)
    expect(
      planeMatrix(rest!.transform, frame.width, frame.height).map((v) => Math.round(v * 1e3) / 1e3),
    ).toEqual([1, 0, 0, 1, 0, 0])
  }, 120_000)

  it('canvas planes use their own track even when another canvas draws the same stop IDs', async () => {
    const flyThrough: CanvasFlyThrough = {
      kind: 'canvas',
      boards: { a: { x: 0, y: 0, rotation: 30 } },
    }
    const own = flyThroughTrack(flyThrough, refs, frame)
    const other: CanvasFlyThrough = { kind: 'canvas', boards: { b: { x: 6000, y: 6000 } } }
    const planes = await flyThroughPlanes(
      structuredClone({ flyThrough: other, track: track(other) }),
    )
    expect(planes(0.5).find((p) => p.index === 1)?.transform).toContain('rotate(0deg)')
    expect(canvasPlanes(own, 0)[0]!.transform).toBe(
      'translate3d(0px, 0px, 0px) rotate(0deg) scale(1)',
    )
    // board b lies below a turned board a: in view while flying, turned against the camera
    expect(canvasPlanes(own, 0.5).find((p) => p.index === 1)?.transform).toMatch(
      /rotate\(-[\d.]+deg\)/,
    )
  })

  it('planes show the boards in view, the current one in front, untransformed at rest', () => {
    const flyThrough: CanvasFlyThrough = { kind: 'canvas' }
    const tr = track(flyThrough)
    expect(canvasPlanes(tr, 0).map((p) => p.index)).toEqual([0])
    expect(canvasPlanes(tr, 0)[0]!.transform).toBe(
      'translate3d(0px, 0px, 0px) rotate(0deg) scale(1)',
    )
    const mid = canvasPlanes(tr, 0.4)
    expect(mid.map((p) => p.index).sort()).toEqual([0, 1])
    const front = mid.reduce((a, b) => (b.z > a.z ? b : a))
    expect(front.index).toBe(0)
    expect(canvasPlanes(tr, 0.6).reduce((a, b) => (b.z > a.z ? b : a)).index).toBe(1)
  })
})
