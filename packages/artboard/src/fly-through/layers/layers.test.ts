// SPDX-License-Identifier: Apache-2.0
// The background layers (docs/spec/fly-through.md, 12): the reader, the layout, each kind's
// matrix, the shared lift mapping, the light mode, the Fixed camera's drift and the order.
import { describe, expect, it } from 'vitest'
import type {
  CanvasFlyThrough,
  SpaceFlyThrough,
  FlyThroughBackLayer,
  StripFlyThrough,
} from '../../types-fly-through'
import { flyThroughTrack } from '../track'
import { cameraAt, canvasTransform } from '../canvas/camera'
import { canvasLayerMatrix, canvasLayerMatrices, canvasLayers } from '../canvas/back'
import { canvasStillSvg } from '../canvas/paint'
import { spaceShot, spaceUnitPx } from '../space/planes'
import { rememberSpace } from '../space/planes'
import { spaceLayerMatrices } from '../space/back'
import { stripScene } from '../strip/world'
import { stillSvg } from '../strip/render'
import { stripShot } from '../strip/world'
import { billboardMatrix } from './billboard'
import { depthOfLift, liftOfDepth } from './depth'
import { cleanLayers } from './sanitize'
import { driftMatrix, placeLayers, standingLayers, type Mat } from './place'
import { layersMarkup } from './svg'
import { StripIds } from '../strip/render'
import * as part from './part'
import { setLayersPart } from './hook'

// the kinds take the layers' code from the hook, as the editor registers it (12.3)
setLayersPart(part)

const FRAME = { width: 1920, height: 1080 }
const STOPS = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
/** a 1 × 1 PNG */
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
/** a 400 × 100 vector band */
const BAND =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 100"><rect width="400" height="100"/></svg>'

const apply = (m: Mat, x: number, y: number) => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
]

describe('the reader', () => {
  it('cleanLayers clamps numbers, drops pictures and assets it cannot draw and keeps unknown values', () => {
    const out = cleanLayers(
      [
        { colors: ['#fff', 'url(x)', '#000'], depth: 9, lift: -4, opacity: 3, extra: 1 },
        { src: 'https://example.com/a.png' },
        { asset: 'missing' },
        { asset: 'band', repeat: 'spiral', align: 'middle-ish' },
        { future: { kind: 'video' } },
        'not a layer',
      ],
      { band: BAND },
    )!
    expect(out).toEqual([
      { colors: ['#fff', '#000'], depth: 2, lift: -1, opacity: 1, extra: 1 },
      { asset: 'band', repeat: 'spiral', align: 'middle-ish' },
      { future: { kind: 'video' } },
    ])
    expect(cleanLayers([{ src: PNG, height: 0, drift: 5 }])).toEqual([
      { src: PNG, height: 0.02, drift: 1 },
    ])
    expect(cleanLayers(Array.from({ length: 20 }, () => ({ colors: ['#fff'] })))).toHaveLength(12)
  })
})

describe('the layout', () => {
  const frame = { width: 1000, height: 500 }
  const box = { x: -1000, y: -50, w: 3000, h: 600 }
  const place = (layer: FlyThroughBackLayer) =>
    placeLayers([layer], { band: BAND }, frame, () => box)[0]!.pieces

  it('a picture layer is laid out by its height, edge, lift and repeat over the coverage', () => {
    // 0.2 of the height: 100 px tall, 400 wide, its bottom on the frame's bottom, lifted 0.1
    const across = place({ asset: 'band', height: 0.2, lift: 0.1 })
    expect(across[0]).toMatchObject({ x: -1200, y: 350, h: 100 })
    expect(across.map((p) => p.x)).toEqual([-1200, -800, -400, 0, 400, 800, 1200, 1600])
    // top-aligned, tiled both ways
    const both = place({ asset: 'band', height: 0.2, align: 'top', repeat: 'both' })
    expect(new Set(both.map((p) => p.y))).toEqual(new Set([-100, 0, 100, 200, 300, 400, 500]))
    // once, centred
    expect(place({ asset: 'band', height: 0.2, repeat: 'none' })).toEqual([
      expect.objectContaining({ x: 300, y: 400, w: 400, h: 100 }),
    ])
    // once without a height: covering the frame, on its edge
    expect(place({ src: PNG, repeat: 'none' })).toEqual([
      expect.objectContaining({ x: 0, y: -500, w: 1000, h: 1000 }),
    ])
    expect(place({ src: PNG, repeat: 'none', align: 'center' })).toEqual([
      expect.objectContaining({ x: 0, y: -250, w: 1000, h: 1000 }),
    ])
    // mirrored copies flip every other one
    const flips = place({ asset: 'band', height: 0.2, mirror: true }).map((p) => !!p.flip)
    expect(flips.every((f, i) => i === 0 || f !== flips[i - 1])).toBe(true)
    // a gradient fills the coverage
    expect(placeLayers([{ colors: ['#fff', '#000'] }], {}, frame, () => box)[0]!.fill).toEqual({
      colors: ['#fff', '#000'],
      box,
    })
  })

  it('layers of depth one or less draw behind the content and deeper ones in front', () => {
    const placed = placeLayers(
      [{ colors: ['#123'], depth: 1.2 }, { colors: ['#456'], depth: 1 }, { colors: ['#789'] }],
      {},
      frame,
      () => box,
    )
    const ids = new StripIds('t')
    const mats = placed.map((): Mat => [1, 0, 0, 1, 0, 0])
    const back = layersMarkup(placed, mats, ids, 500, false)
    const front = layersMarkup(placed, mats, ids, 500, true)
    expect([...back.matchAll(/data-back-layer="(\d)"/g)].map((m) => m[1])).toEqual(['1', '2'])
    expect([...front.matchAll(/data-back-layer="(\d)"/g)].map((m) => m[1])).toEqual(['0'])
  })
})

describe('each kind moves its layers', () => {
  const strip: StripFlyThrough = {
    kind: 'strip',
    theme: 'park',
    layers: [{ colors: ['#9cc'] }, { asset: 'band', depth: 0.45, height: 0.3 }],
    assets: { band: BAND },
  }

  it('a strip layer at depth d moves at d of the camera', () => {
    const track = flyThroughTrack(strip, STOPS, FRAME)
    const scene = stripScene(strip, track)
    const shot = stripShot(scene, 1, 0)
    expect(shot.camX).toBe(1920)
    const svg = stillSvg(scene, shot, FRAME)
    expect(svg).toContain('data-back-layer="0" transform="matrix(1 0 0 1 0 0)"')
    expect(svg).toContain('data-back-layer="1" transform="matrix(1 0 0 1 -864 0)"')
    // the light mode: every layer stands
    expect(stillSvg(scene, shot, FRAME, true)).toContain(
      'data-back-layer="1" transform="matrix(1 0 0 1 0 0)"',
    )
  })

  const canvas: CanvasFlyThrough = {
    kind: 'canvas',
    boards: { a: { x: 960, y: 540 }, b: { x: 3960, y: 540, scale: 0.5 } },
    layers: [
      { colors: ['#fff'] },
      { colors: ['#000'], depth: 0.5 },
      { colors: ['#888'], depth: 1 },
    ],
  }

  it('a canvas layer pans by d of the camera and scales by its zoom to the power d', () => {
    const track = flyThroughTrack(canvas, STOPS.slice(0, 2), FRAME)
    const cam0 = cameraAt(canvas, track, 0)
    const cam = cameraAt(canvas, track, 1)
    expect(cam.zoom).toBeCloseTo(2)
    const m = (d: number) => canvasLayerMatrix(cam, cam0, d, FRAME)
    expect(m(0).map((v) => v + 0)).toEqual([1, 0, 0, 1, 0, 0])
    // depth 0.5: zoom 2^0.5, panned half of the 3000 units the camera moved, at that zoom
    const half = m(0.5)
    expect(half[0]).toBeCloseTo(Math.SQRT2)
    const [cx] = apply(half, 960, 540)
    expect(cx).toBeCloseTo(960 - 0.5 * 3000 * Math.SQRT2, 4)
    // depth 1 is the plane itself: a point of the plane lands where the plane's transform puts it
    const one = m(1)
    const plane = canvasTransform(cam, { x: 960 + 100, y: 540 })
    const px = Number(/translate3d\(([-\d.]+)px/.exec(plane)![1]) + 960
    expect(apply(one, 960 + 100, 540)[0]).toBeCloseTo(px, 3)
    // light: they stand
    const placed = canvasLayers(canvas, track, (t) => cameraAt(canvas, track, t))
    expect(
      canvasLayerMatrices(track, placed, 1, (t) => cameraAt(canvas, track, t), true).every(
        (x) => x.join() === '1,0,0,1,0,0',
      ),
    ).toBe(true)
  })

  it("a decoration's lift and a layer's depth share one mapping and the same parallax", () => {
    expect(depthOfLift(0)).toBe(1)
    expect(liftOfDepth(depthOfLift(720))).toBeCloseTo(720)
    // under depth, at zoom 1, a lifted decoration's offset from the frame's centre grows by its
    // perspective factor, the pan a layer of that depth gets
    const flyThrough: CanvasFlyThrough = { kind: 'canvas', depth: { tilt: 0 } }
    const track = flyThroughTrack(flyThrough, STOPS, FRAME)
    const cam = { ...cameraAt(flyThrough, track, 0), x: 0, y: 0 }
    const lift = 720
    const t = canvasTransform(cam, { x: 100, y: 0, lift })
    const [, x, , z] = /translate3d\(([-\d.]+)px, ([-\d.]+)px, ([-\d.]+)px\)/.exec(t)!.map(Number)
    const D = cam.perspective
    const seen = (x * D) / (D - z)
    expect(seen / x).toBeCloseTo(depthOfLift(lift), 6)
  })

  it('a space layer is a billboard at D over d that is never passed and shifts by d sideways', () => {
    const space: SpaceFlyThrough = {
      kind: 'space',
      stops: { b: { board: { at: [500, 0, -3000] } } },
      layers: [{ colors: ['#000'] }, { colors: ['#fff'], depth: 0.25 }],
    }
    const track = flyThroughTrack(space, STOPS.slice(0, 2), FRAME)
    rememberSpace(track, space)
    const cam0 = spaceShot(track, 0, space).camera
    const unit = spaceUnitPx(track)
    // at the first stop it fills the frame
    const m0 = billboardMatrix(cam0, cam0, 0.25, FRAME, unit)!
    expect(m0.map((v) => Math.round(v * 1e6) / 1e6)).toEqual([1, 0, 0, 1, 0, 0])
    // sideways by 400 units: a board at the rest distance shifts by s px, the layer by s / 4
    const side = {
      ...cam0,
      eye: [cam0.eye[0] + 400, cam0.eye[1], cam0.eye[2]] as typeof cam0.eye,
      target: [cam0.target[0] + 400, cam0.target[1], cam0.target[2]] as typeof cam0.eye,
    }
    const board = 400 * unit
    const m = billboardMatrix(side, cam0, 0.25, FRAME, unit)!
    expect(apply(m, 960, 540)[0] - 960).toBeCloseTo(-board / 4, 3)
    // forward 100 000 units: still in front, the same size
    const ahead = {
      ...cam0,
      eye: [cam0.eye[0], cam0.eye[1], cam0.eye[2] - 1e5] as typeof cam0.eye,
      target: [cam0.target[0], cam0.target[1], cam0.target[2] - 1e5] as typeof cam0.eye,
    }
    const far = billboardMatrix(ahead, cam0, 0.25, FRAME, unit)!
    expect(far[0]).toBeCloseTo(1, 6)
    // the backdrop stands; the light mode stands
    expect(spaceLayerMatrices(space, track, [], 1)).toEqual([])
    const placed = placeLayers(space.layers, {}, FRAME, () => ({ x: 0, y: 0, w: 1, h: 1 }))
    expect(spaceLayerMatrices(space, track, placed, 1)[0]).toEqual([1, 0, 0, 1, 0, 0])
    expect(spaceLayerMatrices(space, track, placed, 1, { light: true })[1]).toEqual([
      1, 0, 0, 1, 0, 0,
    ])
  })

  it('in the light mode every layer stands', () => {
    const track = flyThroughTrack(strip, STOPS, FRAME)
    const scene = stripScene(strip, track)
    const svg = stillSvg(scene, stripShot(scene, 2, 0), FRAME, true)
    expect([...svg.matchAll(/data-back-layer="\d" transform="([^"]*)"/g)].map((m) => m[1])).toEqual(
      ['matrix(1 0 0 1 0 0)', 'matrix(1 0 0 1 0 0)'],
    )
  })

  it("the fixed camera's drift slides a layer and wraps", () => {
    const layer: FlyThroughBackLayer = { asset: 'band', drift: 0.1 }
    expect(driftMatrix(layer, 2, { width: 1000 })[4]).toBeCloseTo(-200)
    expect(driftMatrix(layer, 12, { width: 1000 })[4]).toBeCloseTo(-200)
    expect(driftMatrix({ ...layer, drift: -0.1 }, 2, { width: 1000 })[4]).toBeCloseTo(-800)
    // it wraps at the period it is given
    expect(driftMatrix(layer, 5, { width: 1000 }, 300)[4]).toBeCloseTo(-200)
    expect(driftMatrix({ ...layer, drift: -0.1 }, 2, { width: 1000 }, 300)[4]).toBeCloseTo(-100)
  })

  describe('a drifting layer', () => {
    const frame = { width: 1000, height: 500 }
    // 0.2 of the height: the band is 100 px tall and 400 px wide
    const band: FlyThroughBackLayer = { asset: 'band', height: 0.2, drift: 0.1 }
    const lay = (layer: FlyThroughBackLayer) =>
      standingLayers({ kind: 'fixed', layers: [layer], assets: { band: BAND }, seed: 7 }, frame)[0]

    it("'s period is its tile, twice its tile mirrored, the frame plus its picture drawn once, or the frame for pieces", () => {
      expect(lay(band)!.period).toBe(400)
      expect(lay({ ...band, repeat: 'both' })!.period).toBe(400)
      expect(lay({ ...band, mirror: true })!.period).toBe(800)
      // drawn once: it has left on one side when its copy comes in on the other
      expect(lay({ ...band, repeat: 'none' })!.period).toBe(1400)
      expect(lay({ ...band, repeat: 'y' })!.period).toBe(1400)
      const pieces = lay({ pieces: { assets: ['band'], every: 150, lift: [0, 0] }, drift: 0.1 })!
      expect(pieces.period).toBe(1000)
      // no period: a colour, a picture covering the frame, a layer that does not drift
      expect(lay({ colors: ['#123456'], drift: 0.1 })!.period).toBeUndefined()
      expect(lay({ asset: 'band', repeat: 'none', drift: 0.1 })!.period).toBeUndefined()
      expect(lay({ ...band, drift: 0 })!.period).toBeUndefined()
      // only the Fixed camera drifts its layers
      const model = { kind: 'model', layers: [band], assets: { band: BAND } }
      expect(standingLayers(model, frame)[0]!.period).toBeUndefined()
    })

    /** where the layer's pictures stand in the frame at `seconds`, those in view, left to right */
    const inView = (layer: FlyThroughBackLayer, seconds: number) => {
      const placed = lay(layer)!
      const offset = driftMatrix(layer, seconds, frame, placed.period)[4]
      return placed.pieces
        .map((p) => ({ x: p.x + offset, w: p.w, flip: !!p.flip }))
        .filter((p) => p.x + p.w > 0 && p.x < frame.width)
        .sort((a, b) => a.x - b.x)
    }

    it('stays continuous and bounded over hours of show time', () => {
      const tiled: FlyThroughBackLayer[] = [band, { ...band, mirror: true }]
      const others: FlyThroughBackLayer[] = [
        { ...band, repeat: 'none' },
        { ...band, drift: -0.013, repeat: 'none' },
        { pieces: { assets: ['band'], every: 150, lift: [0, 0] }, drift: 0.07 },
      ]
      const step = 1 / 16
      // 1000 steps from the start, from four hours and from twelve, each across several wraps
      const times = [0, 4 * 3600, 12 * 3600 + 1 / 7].flatMap((from) =>
        Array.from({ length: 1000 }, (_, i) => from + i * step),
      )
      for (const layer of [...tiled, ...others]) {
        const period = lay(layer)!.period!
        const moved = layer.drift! * frame.width * step
        for (const seconds of times) {
          const offset = driftMatrix(layer, seconds, frame, period)[4]
          // bounded: within one period, however long the show has run
          expect(offset).toBeLessThanOrEqual(0)
          expect(offset).toBeGreaterThan(-period)
          // continuous: every picture still in view a step later stands where it stood, less
          // the distance moved; across the wrap, the same picture a period on, so it looks the same
          const now = inView(layer, seconds)
          const later = inView(layer, seconds + step)
          for (const p of now) {
            const x = p.x - moved
            if (x + p.w <= 0 || x >= frame.width) continue
            expect(later.some((q) => Math.abs(q.x - x) < 1e-6 && q.flip === p.flip)).toBe(true)
          }
          // a tiled layer has no edge in view
          if (tiled.includes(layer)) {
            let reach = 0
            for (const p of now) {
              expect(p.x).toBeLessThanOrEqual(reach + 1e-6)
              reach = Math.max(reach, p.x + p.w)
            }
            expect(reach).toBeGreaterThanOrEqual(frame.width)
          }
        }
      }
    })

    it('shows the same picture after a whole period, hours on', () => {
      const placed = lay(band)!
      const lap = placed.period! / (band.drift! * frame.width)
      for (const hours of [0, 1, 7, 24]) {
        const t = hours * 3600 + 5.25
        const a = inView(band, t)
        const b = inView(band, t + lap)
        expect(b.map((p) => p.x)).toEqual(a.map((p) => expect.closeTo(p.x, 6)))
      }
    })
  })
})

describe('stills', () => {
  it("a strip's and a canvas's still include the layers", async () => {
    const strip: StripFlyThrough = {
      kind: 'strip',
      theme: 'park',
      layers: [{ colors: ['#123456'] }],
    }
    const track = flyThroughTrack(strip, STOPS, FRAME)
    const scene = stripScene(strip, track)
    expect(stillSvg(scene, stripShot(scene, 0, 0), FRAME)).toContain('stop-color="#123456"')
    const canvas: CanvasFlyThrough = {
      kind: 'canvas',
      layers: [{ colors: ['#654321'] }, { colors: ['#abcdef'], depth: 1.5 }],
    }
    const ctrack = flyThroughTrack(canvas, STOPS, FRAME)
    const svg = await canvasStillSvg(canvas, ctrack, 0, FRAME, false)
    // the back one under the cards, the front one over them
    expect(svg.indexOf('#654321')).toBeLessThan(svg.indexOf('<rect transform'))
    expect(svg.indexOf('#abcdef')).toBeGreaterThan(svg.lastIndexOf('<rect transform'))
  })
})
