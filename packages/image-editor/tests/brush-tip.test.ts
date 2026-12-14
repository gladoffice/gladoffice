// SPDX-License-Identifier: Apache-2.0
// The brush tip and taper (docs/spec/image-editor.md, Tools › Brush tip and taper): the
// dab engine's tips, their angle and roundness, a tip that follows the stroke, taper, and
// dabs spaced by arc length.
import { describe, expect, it } from 'vitest'
import { PictureDoc } from '../src/doc'
import type { Dynamics, Tip } from '../src/paint'
import { Stroke } from '../src/stroke'
import { at, solid } from './harness'

type Mode = 'brush' | 'eraser' | 'smudge'
interface Paint {
  mode?: Mode
  size?: number
  hardness?: number
  tip?: Partial<Tip>
  dynamics?: Partial<Dynamics>
  finish?: boolean
  w?: number
  h?: number
  doc?: PictureDoc
}

/** one stroke through `points` on a transparent picture (or `doc`); the layer's pixels */
function paint(points: [number, number][], o: Paint = {}) {
  const doc = o.doc ?? new PictureDoc(o.w ?? 120, o.h ?? 80)
  const edit = doc.begin('brush')!
  const stroke = new Stroke(doc.layer.pixels, edit, {
    mode: o.mode ?? 'brush',
    size: o.size ?? 20,
    opacity: 1,
    hardness: o.hardness ?? 1,
    color: [0, 0, 0],
    strength: 0.8,
    tip: o.tip,
    dynamics: o.dynamics,
  })
  for (const [x, y] of points) stroke.to(x, y)
  if (o.finish !== false) stroke.finish()
  doc.commit(edit)
  return { pixels: doc.layer.pixels, stroke }
}

const alpha = (p: { width: number; data: Uint8ClampedArray }, x: number, y: number) =>
  at(p, x, y)[3]!
/** how many pixels of column x (or row y) have any paint */
function column(p: { width: number; height: number; data: Uint8ClampedArray }, x: number) {
  let n = 0
  for (let y = 0; y < p.height; y++) if (alpha(p, x, y) > 0) n++
  return n
}
function row(p: { width: number; height: number; data: Uint8ClampedArray }, y: number) {
  let n = 0
  for (let x = 0; x < p.width; x++) if (alpha(p, x, y) > 0) n++
  return n
}
const line = (x0: number, x1: number, y: number, step = 1): [number, number][] => {
  const out: [number, number][] = []
  for (let x = x0; x <= x1; x += step) out.push([x, y])
  return out
}

describe('brush tip', () => {
  it('the default round tip paints as before', () => {
    const { pixels } = paint([
      [20, 40],
      [100, 40],
    ])
    // a band the size wide, round at its ends, fully painted on its middle line
    expect(column(pixels, 60)).toBe(20)
    for (let x = 20; x <= 100; x++) expect(alpha(pixels, x, 40)).toBe(255)
    expect(alpha(pixels, 9, 40)).toBe(0)
    expect(alpha(pixels, 11, 40)).toBe(255)
    expect(alpha(pixels, 11, 31)).toBe(0)
    const explicit = paint(
      [
        [20, 40],
        [100, 40],
      ],
      { tip: { shape: 'round', roundness: 1, angle: 0, angleFollowsStroke: false } },
    )
    expect(Buffer.from(explicit.pixels.data).equals(Buffer.from(pixels.data))).toBe(true)
  })

  it('a flat tip at an angle paints a thin line along its long axis and a wide one across it', () => {
    const tip = { shape: 'flat' as const, roundness: 0.2, angle: 0 }
    const along = paint(line(20, 100, 40, 10), { tip }).pixels
    expect(column(along, 60)).toBeLessThanOrEqual(5)
    expect(column(along, 60)).toBeGreaterThanOrEqual(3)
    const across = paint(
      [
        [60, 10],
        [60, 70],
      ],
      { tip },
    ).pixels
    expect(row(across, 40)).toBeGreaterThanOrEqual(19)
    expect(row(across, 40)).toBeLessThanOrEqual(21)
    // turned by 90°, the horizontal stroke is the wide one
    const turned = paint(line(20, 100, 40, 10), { tip: { ...tip, angle: 90 } }).pixels
    expect(column(turned, 60)).toBeGreaterThanOrEqual(19)
  })

  it('a tip that follows the stroke keeps its width along a turn', () => {
    const tip = { shape: 'flat' as const, roundness: 0.15, angle: 90, angleFollowsStroke: true }
    const { pixels } = paint(
      [
        [10, 15],
        [70, 15],
        [70, 75],
      ],
      { tip, w: 100, h: 100 },
    )
    // across the horizontal leg and across the vertical leg: the full size each time
    expect(column(pixels, 35)).toBeGreaterThanOrEqual(19)
    expect(row(pixels, 50)).toBeGreaterThanOrEqual(19)
    // a fixed tip at 90° is a thin line on the vertical leg
    const fixed = paint(
      [
        [10, 15],
        [70, 15],
        [70, 75],
      ],
      { tip: { ...tip, angleFollowsStroke: false }, w: 100, h: 100 },
    ).pixels
    expect(row(fixed, 50)).toBeLessThanOrEqual(5)
  })

  it('a following tip waits for the first move, and a stroke that never moves gets one dab at the angle', () => {
    const tip = { shape: 'flat' as const, roundness: 0.2, angleFollowsStroke: true }
    const doc = new PictureDoc(60, 60)
    const edit = doc.begin('brush')!
    const stroke = new Stroke(doc.layer.pixels, edit, {
      mode: 'brush',
      size: 20,
      opacity: 1,
      hardness: 1,
      color: [0, 0, 0],
      tip,
    })
    stroke.to(30, 30)
    expect(alpha(doc.layer.pixels, 30, 30)).toBe(0)
    stroke.finish()
    // angle 0: a horizontal dab
    expect(row(doc.layer.pixels, 30)).toBeGreaterThanOrEqual(19)
    expect(column(doc.layer.pixels, 30)).toBeLessThanOrEqual(5)
  })

  it('a bristle tip leaves streaks along the stroke, the same for the same stroke', () => {
    const tip = { shape: 'bristle' as const, roundness: 0.3, angle: 90, angleFollowsStroke: true }
    const path: [number, number][] = [
      [15, 40],
      [105, 40],
    ]
    const { pixels } = paint(path, { size: 40, tip })
    const rows: number[] = []
    for (let y = 24; y <= 56; y++) rows.push(alpha(pixels, 60, y))
    // some bristles strong, some dry
    expect(Math.max(...rows) - Math.min(...rows)).toBeGreaterThan(80)
    // a streak keeps its strength along the stroke
    for (let y = 28; y <= 52; y++)
      expect(Math.abs(alpha(pixels, 45, y) - alpha(pixels, 75, y))).toBeLessThan(20)
    const again = paint(path, { size: 40, tip }).pixels
    expect(Buffer.from(again.data).equals(Buffer.from(pixels.data))).toBe(true)
  })

  it("taper start and end shrink the stroke's ends to a point", () => {
    const dynamics = { taperStart: 30, taperEnd: 30 }
    const { pixels } = paint(line(10, 110, 40, 5), { dynamics })
    expect(column(pixels, 60)).toBe(20)
    expect(column(pixels, 14)).toBeLessThanOrEqual(5)
    expect(column(pixels, 106)).toBeLessThanOrEqual(5)
    expect(column(pixels, 25)).toBeGreaterThan(column(pixels, 14))
    expect(column(pixels, 25)).toBeLessThan(20)
    // nothing before the first point or after the last
    expect(alpha(pixels, 5, 40)).toBe(0)
    expect(alpha(pixels, 114, 40)).toBe(0)
  })

  it('with taper end the tail is painted when the stroke finishes', () => {
    const { pixels, stroke } = paint(line(10, 110, 40, 5), {
      dynamics: { taperEnd: 30 },
      finish: false,
    })
    expect(alpha(pixels, 60, 40)).toBe(255)
    expect(alpha(pixels, 95, 40)).toBe(0)
    expect(stroke.box[2]).toBeLessThanOrEqual(92)
    const done = paint(line(10, 110, 40, 5), { dynamics: { taperEnd: 30 } }).pixels
    expect(alpha(done, 95, 40)).toBe(255)
    expect(alpha(done, 106, 40)).toBeGreaterThan(0)
  })

  it('dabs are spaced by arc length: dense and sparse points paint alike', () => {
    const o = { size: 14, hardness: 0.5, dynamics: { taperStart: 20, taperEnd: 20 } }
    const sparse = paint(
      [
        [10, 20],
        [110, 60],
      ],
      o,
    ).pixels
    const dense: [number, number][] = []
    for (let k = 0; k <= 100; k++) dense.push([10 + k, 20 + 0.4 * k])
    const many = paint(dense, o).pixels
    let worst = 0
    for (let i = 0; i < many.data.length; i++)
      worst = Math.max(worst, Math.abs(many.data[i]! - sparse.data[i]!))
    expect(worst).toBeLessThanOrEqual(3)
  })

  it('a thin tip moved across its width leaves no gaps', () => {
    const { pixels } = paint(
      [
        [20, 40],
        [100, 40],
      ],
      { size: 40, tip: { shape: 'round', roundness: 0.05, angle: 90 } },
    )
    for (let x = 22; x <= 98; x++) expect(alpha(pixels, x, 40)).toBeGreaterThan(0)
    // thinner than a pixel and on whole pixels: still a line (Codex review, 2026-12-14)
    const hair = paint(
      [
        [20, 40],
        [100, 40],
      ],
      { tip: { shape: 'flat', roundness: 0.05, angle: 90 } },
    ).pixels
    for (let x = 22; x <= 98; x++) expect(alpha(hair, x, 40), `x ${x}`).toBeGreaterThan(0)
    // past a sharp turn, and after turning straight back
    const corner = paint(
      [
        [20, 40],
        [81, 40],
        [81, 79],
      ],
      { size: 40, tip: { shape: 'flat', roundness: 0.1, angle: 90 }, h: 120 },
    ).pixels
    for (let y = 42; y <= 78; y++) expect(alpha(corner, 81, y), `y ${y}`).toBeGreaterThan(0)
    const back = paint(
      [
        [20, 40],
        [60, 40],
        [55, 40],
        [20, 40],
      ],
      { size: 20, tip: { shape: 'flat', roundness: 0.1, angle: 90, angleFollowsStroke: true } },
    ).pixels
    for (let x = 22; x <= 58; x++) expect(alpha(back, x, 40), `x ${x}`).toBeGreaterThan(0)
  })

  it('the eraser and the smudge take the tip and the taper', () => {
    const tip = { shape: 'flat' as const, roundness: 0.2, angle: 0 }
    const erased = paint(line(20, 100, 40, 10), {
      mode: 'eraser',
      tip,
      doc: new PictureDoc(120, 80, solid(120, 80, [9, 9, 9, 255])),
    }).pixels
    expect(alpha(erased, 60, 40)).toBe(0)
    expect(alpha(erased, 60, 46)).toBe(255)
    // taper: the eraser's ends are thin
    const tapered = paint(line(20, 100, 40, 10), {
      mode: 'eraser',
      dynamics: { taperStart: 30 },
      doc: new PictureDoc(120, 80, solid(120, 80, [9, 9, 9, 255])),
    }).pixels
    let cleared = 0
    for (let y = 0; y < 80; y++) if (alpha(tapered, 24, y) < 255) cleared++
    expect(cleared).toBeLessThan(8)
    // the smudge drags a red block along a thin flat tip only
    const red = solid(120, 80, [255, 255, 255, 255])
    for (let y = 0; y < 80; y++)
      for (let x = 0; x < 30; x++) red.data.set([255, 0, 0, 255], (y * 120 + x) * 4)
    const smudged = paint(line(20, 80, 40, 4), {
      mode: 'smudge',
      tip,
      doc: new PictureDoc(120, 80, red),
    }).pixels
    expect(at(smudged, 40, 40)[1]).toBeLessThan(250)
    expect(at(smudged, 40, 46)).toEqual([255, 255, 255, 255])
  })
})
