// SPDX-License-Identifier: Apache-2.0
// The wet media in the stroke engine (docs/spec/image-editor.md, Brush engine › Wet media,
// Wiring): the Brush's stroke hands each dab to the wash or the pickup with its own tip as
// the cover, the undo tiles' copy as the layer before the stroke and the picture's paper.
import { describe, expect, it } from 'vitest'
import { drawTip } from '../src/brush/draw-media'
import { strokeLook } from '../src/brush/fields'
import type { GrayMap } from '../src/brush/grain'
import { presetById } from '../src/brush/presets'
import { strokeCoverage } from '../src/brush/preview'
import { TileEdit } from '../src/history'
import { blank, type Pixels } from '../src/pixels'
import { Stroke } from '../src/stroke'

const at = (p: Pixels, x: number, y: number) => [
  ...p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 4),
]

/** a white picture, or red left of `split` and blue right of it */
function picture(w: number, h: number, split = -1): Pixels {
  const p = blank(w, h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      p.data.set(
        split < 0 ? [255, 255, 255, 255] : x < split ? [255, 0, 0, 255] : [0, 0, 255, 255],
        (y * w + x) * 4,
      )
  return p
}

function paint(
  p: Pixels,
  values: object,
  points: [number, number][],
  extra: {
    color?: [number, number, number]
    mask?: Uint8Array
    paper?: GrayMap
    opacity?: number
  } = {},
) {
  const edit = new TileEdit(() => p, 'brush')
  const look = strokeLook(values, extra.paper ? 'watercolour' : 'smooth', (id) =>
    id === 'watercolour' && extra.paper ? [extra.paper] : null,
  )
  const stroke = new Stroke(p, edit, {
    mode: 'brush',
    size: 20,
    opacity: extra.opacity ?? 1,
    hardness: 0.8,
    color: extra.color ?? [40, 90, 200],
    mask: extra.mask ?? null,
    ...look,
  })
  for (const [x, y] of points) stroke.to(x, y)
  return { stroke, edit }
}

const darkness = (p: Pixels, x: number, y: number) =>
  255 * 3 -
  at(p, x, y)
    .slice(0, 3)
    .reduce((a, b) => a + b, 0)

describe('wet media in the stroke', () => {
  it('a watercolour stroke darkens its edge when it ends', () => {
    const p = picture(120, 60)
    const wash = { wet: { edgeDarkening: 80 } }
    const { stroke } = paint(
      p,
      wash,
      [
        [20, 30],
        [100, 30],
      ],
      { opacity: 0.5 },
    )
    const edgeBefore = darkness(p, 60, 22)
    const middleBefore = darkness(p, 60, 30)
    stroke.finish()
    expect(darkness(p, 60, 22)).toBeGreaterThan(edgeBefore)
    expect(darkness(p, 60, 30)).toBe(middleBefore)
    expect(darkness(p, 60, 22)).toBeGreaterThan(darkness(p, 60, 30))
  })

  it('an oil stroke drags the colour it crosses', () => {
    const drag = (values: object) => {
      const p = picture(120, 40, 50)
      const { stroke } = paint(
        p,
        values,
        [
          [20, 20],
          [100, 20],
        ],
        { color: [0, 200, 0] },
      )
      stroke.finish()
      return at(p, 80, 20)
    }
    const oil = drag({ wet: { pickup: 60, wetness: 90 } })
    const plain = drag({})
    // past the boundary the oil brush still carries the red it crossed; the plain brush lays green
    expect(oil[0]!).toBeGreaterThan(plain[0]! + 20)
    expect(plain).toEqual([0, 200, 0, 255])
  })

  it('a wet stroke keeps to the selection and is one undo step', () => {
    const p = picture(80, 40)
    const mask = new Uint8Array(80 * 40)
    for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) mask[y * 80 + x] = 255
    const { stroke, edit } = paint(
      p,
      { wet: { edgeDarkening: 50 } },
      [
        [10, 20],
        [70, 20],
      ],
      { mask },
    )
    stroke.finish()
    expect(at(p, 20, 20)).not.toEqual([255, 255, 255, 255])
    expect(at(p, 60, 20)).toEqual([255, 255, 255, 255])
    edit.finish()!.undo()
    expect(at(p, 20, 20)).toEqual([255, 255, 255, 255])
  })

  it('a wash on Smooth paper does not granulate', () => {
    const grain: GrayMap = { width: 2, height: 1, data: new Uint8Array([0, 255]) }
    const smooth = strokeLook({ wet: { granulation: 100 } }, 'smooth', () => [grain])
    const watercolour = strokeLook({ wet: { granulation: 100 } }, 'watercolour', () => [grain])
    expect(smooth.wet.grain).toBeNull()
    expect(watercolour.wet.grain).toBe(grain)
  })

  it("a wash's preview paints as its stroke, on Smooth paper and on a grained one", () => {
    let s = 9
    const data = new Uint8Array(64 * 64).map(() => (s = (s * 1103515245 + 12345) >>> 0) >>> 24)
    const grain: GrayMap = { width: 64, height: 64, data }
    const values = { size: 24, texture: { grain: 60 }, wet: { granulation: 90 } }
    const points: [number, number, number][] = [
      [20, 30, 1],
      [60, 26, 0.7],
      [100, 34, 1],
    ]
    for (const paper of ['smooth', 'watercolour'] as const) {
      const p = blank(120, 60)
      const edit = new TileEdit(() => p, 'brush')
      const stroke = new Stroke(p, edit, {
        mode: 'brush',
        size: 24,
        opacity: 1,
        hardness: 0.7,
        color: [0, 0, 0],
        ...strokeLook(values, paper, (id) => (id === paper ? [grain] : null)),
        seed: 1,
      })
      for (const [x, y, pressure] of points) stroke.to(x, y, pressure)
      stroke.finish()
      const real = Float32Array.from({ length: 120 * 60 }, (_, i) => p.data[i * 4 + 3]! / 255)
      const shown = strokeCoverage(120, 60, values, points, { paper: grain, paperId: paper })
      expect(shown, paper).toEqual(real)
    }
  })

  it('wet strokes lay their dabs an eighth of the size apart', () => {
    const dabs = (values: object) => {
      const p = picture(200, 40)
      let touched = 0
      const edit = new TileEdit(() => p, 'brush')
      const stroke = new Stroke(
        p,
        {
          touch: (...b: [number, number, number, number]) => (touched++, edit.touch(...b)),
          original: (x, y, out) => edit.original(x, y, out),
        },
        {
          mode: 'brush',
          size: 40,
          opacity: 1,
          hardness: 0.8,
          color: [0, 0, 0],
          ...strokeLook(values),
        },
      )
      stroke.to(20, 20)
      stroke.to(180, 20)
      return touched
    }
    // 160 px of way: 16 dabs a quarter of the size apart, 32 an eighth apart (a wet dab's box is
    // touched by the stroke and by its medium)
    expect(dabs({})).toBe(17)
    expect(dabs({ wet: { pickup: 50 } })).toBeGreaterThanOrEqual(33)
  })

  it("the palette knife's thin edge shows no periodic tick along a straight stroke", () => {
    const p = picture(260, 120)
    for (let i = 0; i < p.data.length; i += 4) p.data.set([190, 40, 40, 255], i)
    const knife = drawTip('knife')
    const values = presetById('palette-knife')!.values
    const edit = new TileEdit(() => p, 'brush')
    const stroke = new Stroke(p, edit, {
      mode: 'brush',
      size: 40,
      opacity: 1,
      hardness: 0.7,
      color: [240, 200, 40],
      ...strokeLook(values, 'smooth', (id) => (id === 'knife' ? knife : null)),
      seed: 1,
    })
    for (let x = 20; x <= 240; x += 3) stroke.to(x, 60, 1)
    stroke.finish()
    // a row along the stroke changes only slowly (the ink running out); a tick is a change
    // from one pixel to the next that its neighbours two away do not share
    let worst = 0
    for (let y = 30; y < 92; y++) {
      let sum = 0
      for (let x = 62; x < 168; x++)
        for (let c = 0; c < 3; c++) {
          const v = (x: number) => p.data[(y * p.width + x) * 4 + c]!
          sum += Math.abs(v(x) - (v(x - 2) + v(x + 2)) / 2)
        }
      worst = Math.max(worst, sum / (106 * 3))
    }
    expect(worst).toBeLessThan(1)
  })
})
