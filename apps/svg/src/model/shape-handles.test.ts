// SPDX-License-Identifier: Apache-2.0
// The rectangle's and the ellipse's own handles, in the shape's own coordinates
// (docs/spec/svg-editor.md, Shape handles).
import { describe, expect, it } from 'vitest'
import { applyMatrix, matrixForTransform } from './geometry'
import { createEllipse, createRect } from './factories'
import {
  dragShapeHandle,
  pickHandle,
  resizeShapePatch,
  shapeHandles,
  SQUARE_CORNERS,
  transformIsFree,
} from './shape-handles'
import type { AnimTrack, EllipseNode, RectNode } from './types'

const rect = (extra: Parameters<typeof createRect>[0] = {}) =>
  createRect({ id: 'r', width: 100, height: 60, transform: { x: 10, y: 20 }, ...extra })
const ellipse = (extra: Parameters<typeof createEllipse>[0] = {}) =>
  createEllipse({ id: 'e', rx: 50, ry: 30, transform: { x: 200, y: 100 }, ...extra })

const at = (node: RectNode | EllipseNode, name: string) =>
  shapeHandles(node, { origin: true }).find((handle) => handle.name === name)!

describe('the rectangle', () => {
  it("the rectangle's corner handles resize it in its own axes, also rotated", () => {
    const node = rect()
    expect(at(node, 'rect-origin').point).toEqual({ x: 0, y: 0 })
    expect(at(node, 'rect-size').point).toEqual({ x: 100, y: 60 })
    expect(dragShapeHandle(node, 'rect-size', { x: 130, y: 70 }, false)).toEqual({
      width: 130,
      height: 70,
    })
    // never under a pixel a side
    expect(dragShapeHandle(node, 'rect-size', { x: -20, y: 0.2 }, false)).toEqual({
      width: 1,
      height: 1,
    })

    // the top-left handle: the bottom-right corner stays where it was on the artboard, also
    // on a rotated and scaled rectangle
    const turned = rect({ transform: { x: 10, y: 20, rotation: 30, scaleX: 2, scaleY: 1.5 } })
    const corner = applyMatrix(matrixForTransform(turned.transform), { x: 100, y: 60 })
    const patch = dragShapeHandle(turned, 'rect-origin', { x: 20, y: -10 }, false)
    expect(patch).toMatchObject({ width: 80, height: 70 })
    const after = { ...turned.transform, ...patch.transform }
    const moved = applyMatrix(matrixForTransform(after), { x: 80, y: 70 })
    expect(moved.x).toBeCloseTo(corner.x)
    expect(moved.y).toBeCloseTo(corner.y)
    // the new top-left corner is where the pointer was, in the old coordinates
    const origin = applyMatrix(matrixForTransform(after), { x: 0, y: 0 })
    const pointer = applyMatrix(matrixForTransform(turned.transform), { x: 20, y: -10 })
    expect(origin.x).toBeCloseTo(pointer.x)
    expect(origin.y).toBeCloseTo(pointer.y)
    // a centred anchor stays the centre
    expect(after.anchorX).toBeCloseTo(40)
    expect(after.anchorY).toBeCloseTo(35)
  })

  it('the rounding handles set rx and ry; Ctrl makes them equal; Ctrl+click removes them', () => {
    const rounded = rect({ rx: 10, ry: 20 })
    expect(at(rounded, 'rect-rx').point).toEqual({ x: 90, y: 0 })
    expect(at(rounded, 'rect-ry').point).toEqual({ x: 100, y: 20 })
    // the top-edge handle sets rx, the side one ry; each within half its side
    expect(dragShapeHandle(rounded, 'rect-rx', { x: 75, y: 3 }, false)).toEqual({ rx: 25, ry: 20 })
    expect(dragShapeHandle(rounded, 'rect-rx', { x: -50, y: 0 }, false)).toEqual({
      rx: 50,
      ry: 20,
    })
    expect(dragShapeHandle(rounded, 'rect-ry', { x: 100, y: 25 }, false)).toEqual({
      rx: 10,
      ry: 25,
    })
    expect(dragShapeHandle(rounded, 'rect-ry', { x: 100, y: 90 }, false)).toEqual({
      rx: 10,
      ry: 30,
    })
    // Ctrl: equal radii, ry left out (an absent ry is rx)
    expect(dragShapeHandle(rounded, 'rect-rx', { x: 75, y: 0 }, true)).toEqual({
      rx: 25,
      ry: undefined,
    })
    expect(SQUARE_CORNERS).toEqual({ rx: 0, ry: undefined })
    // equal radii within the smaller half-side, so SVG draws them equal
    const flat = rect({ width: 100, height: 20, rx: 5 })
    expect(dragShapeHandle(flat, 'rect-rx', { x: 60, y: 0 }, true)).toEqual({
      rx: 10,
      ry: undefined,
    })
  })

  it('a square corner rounds on both axes, its handles kept in from the corner', () => {
    const square = rect()
    // with an inset the handles sit apart from the corner, their values still on it
    const handles = shapeHandles(square, { origin: true, inset: { x: 16, y: 16 } })
    const rx = handles.find((handle) => handle.name === 'rect-rx')!
    const ry = handles.find((handle) => handle.name === 'rect-ry')!
    expect(rx.point).toEqual({ x: 84, y: 0 })
    expect(rx.value).toEqual({ x: 100, y: 0 })
    expect(ry.point).toEqual({ x: 100, y: 16 })
    expect(ry.value).toEqual({ x: 100, y: 0 })
    // the first rounding of a square corner is circular, as one SVG radius is
    expect(dragShapeHandle(square, 'rect-ry', { x: 100, y: 12 }, false)).toEqual({
      rx: 12,
      ry: undefined,
    })
  })

  it('rounding handles stacked on a tiny rectangle go by the axis of the first move', () => {
    const square = rect()
    const both = ['rect-rx', 'rect-ry'] as const
    expect(pickHandle(square, both, { x: -5, y: 1 })).toBe('rect-rx')
    expect(pickHandle(square, both, { x: 1, y: 6 })).toBe('rect-ry')
  })
})

describe('the ellipse', () => {
  it("the ellipse's radius handles keep the centre; Ctrl makes a circle", () => {
    const node = ellipse()
    expect(at(node, 'ellipse-rx').point).toEqual({ x: 50, y: 0 })
    expect(at(node, 'ellipse-ry').point).toEqual({ x: 0, y: -30 })
    expect(dragShapeHandle(node, 'ellipse-rx', { x: 70, y: 4 }, false)).toEqual({ rx: 70 })
    expect(dragShapeHandle(node, 'ellipse-ry', { x: 3, y: -45 }, false)).toEqual({ ry: 45 })
    expect(dragShapeHandle(node, 'ellipse-ry', { x: 3, y: -45 }, true)).toEqual({
      rx: 45,
      ry: 45,
    })
    expect(dragShapeHandle(node, 'ellipse-rx', { x: 0, y: 0 }, false)).toEqual({ rx: 0.5 })
  })

  it('an arc handle dropped inside makes a slice and outside an open arc', () => {
    const node = ellipse()
    // a whole ellipse: both arc handles on the right, with the rx handle
    expect(at(node, 'arc-start').point).toEqual({ x: 50, y: 0 })
    expect(at(node, 'arc-end').point).toEqual({ x: 50, y: 0 })
    // inside, at 90° (straight down)
    expect(dragShapeHandle(node, 'arc-start', { x: 0, y: 20 }, false)).toEqual({
      startAngle: 90,
      endAngle: 0,
      arcType: 'slice',
    })
    // outside
    expect(dragShapeHandle(node, 'arc-end', { x: 0, y: -40 }, false)).toEqual({
      startAngle: 0,
      endAngle: 270,
      arcType: 'arc',
    })
    // a chord stays a chord inside, opens outside
    const chord = ellipse({ startAngle: 0, endAngle: 180, arcType: 'chord' })
    expect(dragShapeHandle(chord, 'arc-end', { x: -10, y: 10 }, false).arcType).toBe('chord')
    expect(dragShapeHandle(chord, 'arc-end', { x: -90, y: 90 }, false).arcType).toBe('arc')
  })

  it('Ctrl snaps an arc angle to 15 degrees; equal angles make the whole ellipse', () => {
    const node = ellipse({ startAngle: 0, endAngle: 120, arcType: 'slice' })
    const point = (degrees: number) => ({
      x: 25 * Math.cos((degrees * Math.PI) / 180),
      y: 15 * Math.sin((degrees * Math.PI) / 180),
    })
    expect(dragShapeHandle(node, 'arc-end', point(97), true).endAngle).toBe(90)
    expect(dragShapeHandle(node, 'arc-end', point(97), false).endAngle).toBeCloseTo(97)
    expect(dragShapeHandle(node, 'arc-end', point(2), true)).toEqual({
      startAngle: undefined,
      endAngle: undefined,
      arcType: undefined,
    })
  })

  it('on a whole ellipse the first move picks the radius or the arc', () => {
    const node = ellipse()
    const stacked = ['ellipse-rx', 'arc-start', 'arc-end'] as const
    expect(pickHandle(node, stacked, { x: 6, y: 1 })).toBe('ellipse-rx')
    expect(pickHandle(node, stacked, { x: -6, y: 0 })).toBe('ellipse-rx')
    // round the outline: clockwise (down at the right) the start, anticlockwise the end
    expect(pickHandle(node, stacked, { x: 0, y: 6 })).toBe('arc-start')
    expect(pickHandle(node, stacked, { x: -1, y: -6 })).toBe('arc-end')
    // one arc end on the radius handle goes round the outline either way
    const quarter = ellipse({ startAngle: 0, endAngle: 90, arcType: 'arc' })
    const one = ['ellipse-rx', 'arc-start'] as const
    expect(pickHandle(quarter, one, { x: 0, y: -6 })).toBe('arc-start')
    expect(pickHandle(quarter, one, { x: 0, y: 6 })).toBe('arc-start')
    expect(pickHandle(quarter, one, { x: 6, y: 1 })).toBe('ellipse-rx')
  })

  it('inside or outside is where the pointer is, not where the grabbed handle is', () => {
    const round = ellipse({ rx: 50, ry: 50 })
    // the handle (grab offset taken off) is inside, the pointer itself outside
    const patch = dragShapeHandle(round, 'arc-end', { x: 40, y: 27 }, false, { x: 40, y: 35 })
    expect(patch.arcType).toBe('arc')
  })
})

describe('a resize by the scale handles', () => {
  it('a scale handle resizes a single rectangle or ellipse without stretching it', () => {
    const node = rect({ rx: 8 })
    const patch = resizeShapePatch(node, { x: 2, y: 0.5 }, { x: 110, y: 35 })!
    expect(patch).toEqual({
      width: 200,
      height: 30,
      transform: { x: 10, y: 20, anchorX: 100, anchorY: 15 },
    })
    // rx stays: the corners are not stretched; the scale stays 1
    expect(patch).not.toHaveProperty('rx')
    const round = resizeShapePatch(ellipse(), { x: 1.5, y: 2 }, { x: 260, y: 100 })!
    expect(round).toEqual({ rx: 75, ry: 60, transform: { x: 260, y: 100, anchorX: 0, anchorY: 0 } })
  })

  it('a skewed, keyed or recorded shape still scales', () => {
    expect(
      resizeShapePatch(rect({ transform: { skewX: 10 } }), { x: 2, y: 1 }, { x: 0, y: 0 }),
    ).toBe(null)
    const node = rect()
    const key = (property: AnimTrack['property']): AnimTrack => ({
      id: 't',
      nodeId: 'r',
      property,
      keyframes: [],
    })
    expect(transformIsFree(node, [], false)).toBe(true)
    expect(transformIsFree(node, [], true)).toBe(false)
    expect(transformIsFree(node, [key('x')], false)).toBe(false)
    expect(transformIsFree(node, [key('scaleY')], false)).toBe(false)
    expect(transformIsFree(node, [key('opacity')], false)).toBe(true)
    expect(transformIsFree({ ...node, boneId: 'arm' }, [], false)).toBe(false)
    // and no top-left handle then
    expect(shapeHandles(node, { origin: false }).map((handle) => handle.name)).toEqual([
      'rect-size',
      'rect-rx',
      'rect-ry',
    ])
  })
})
