// SPDX-License-Identifier: Apache-2.0
// The gallery shapes' geometry in the SVG editor (docs/spec/svg-editor.md, Basic shapes).
import { describe, expect, it } from 'vitest'
import { pathDataToCubicPaths } from '../engine/path'
import { applyMatrix, matrixForTransform } from '../model/geometry'
import type { ShapeNode, Vec2 } from '../model/types'
import { MAX_SHAPE_SIZE } from '../model/factories'
import {
  adjustFromHandle,
  bakeShapeScale,
  newShapeNode,
  redrawShape,
  shapeGallery,
  shapeHandles,
  shapeOutline,
} from './shape-path'

/** The outline's points (curve ends) in the layer's own px. */
function points(d: string): Vec2[] {
  return (pathDataToCubicPaths(d) ?? []).flatMap((path) => path.vertices)
}

function box(d: string) {
  const all = points(d)
  const xs = all.map((p) => p.x)
  const ys = all.map((p) => p.y)
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
  }
}

describe('gallery shapes', () => {
  it('the flyout lists the gallery groups and shapes', () => {
    const groups = shapeGallery()
    const ids = groups.flatMap((group) => group.shapes.map((shape) => shape.id))
    expect(groups.map((group) => group.label)).toEqual(
      expect.arrayContaining([
        'Rectangles',
        'Basic shapes',
        'Block arrows',
        'Flowchart',
        'Callouts',
      ]),
    )
    // stars of 4 to 32 points and the heart come from the gallery
    expect(ids).toEqual(expect.arrayContaining(['star-5', 'heart', 'prst:star4', 'prst:star32']))
    expect(ids.length).toBeGreaterThan(150)
    expect(new Set(ids).size).toBe(ids.length)
    for (const group of groups)
      for (const shape of group.shapes) expect(shape.d, shape.id).toMatch(/^M/)
  })

  it('an outline fills the layer box in its own px', () => {
    const { d } = shapeOutline('rect', 200, 80)
    expect(box(d)).toEqual({ minX: 0, maxX: 200, minY: 0, maxY: 80 })
    const star = box(shapeOutline('star-5', 120, 120).d)
    expect(star.minY).toBeCloseTo(0)
    expect(star.maxX).toBeLessThanOrEqual(120)
  })

  it('a ring keeps its even-odd fill rule in the layer attributes', () => {
    const ring = Object.values(shapeGallery())
      .flatMap((group) => group.shapes)
      .find((shape) => shape.fillRule === 'evenodd')!
    const node = newShapeNode(ring.id, { x: 0, y: 0, width: 50, height: 50 })
    expect(node.attrs?.['fill-rule']).toBe('evenodd')
    expect(newShapeNode('rect', { x: 0, y: 0, width: 50, height: 50 }).attrs).toBeUndefined()
  })

  it('resizing draws the outline again at the new size, curves not stretched', () => {
    const pill = newShapeNode('rounded-rect', { x: 10, y: 20, width: 100, height: 100 })
    // a corner radius stays circular: 12 % of the shorter side, not stretched with the box
    const wide = redrawShape(pill, { width: 300 })
    expect(wide.width).toBe(300)
    expect(wide.d).not.toBe(pill.d)
    expect(wide.d).toBe(shapeOutline('rounded-rect', 300, 100).d)
    // the top left corner stays where it was, the pivot at the centre
    expect(wide.transform).toMatchObject({ x: 10, y: 20, anchorX: 150, anchorY: 50 })
  })

  it('a handle resize turns the scale into the size, the layer covering the same box', () => {
    const shape = newShapeNode('star-5', { x: 100, y: 100, width: 80, height: 40 })
    const scaled: ShapeNode = {
      ...shape,
      transform: { ...shape.transform, rotation: 30, scaleX: 2, scaleY: -1.5 },
    }
    const baked = bakeShapeScale(scaled)
    expect(baked).toMatchObject({ width: 160, height: 60 })
    expect(baked.transform).toMatchObject({ scaleX: 1, scaleY: -1, rotation: 30 })
    // a corner of the box lands on the same artboard point
    const before = applyMatrix(matrixForTransform(scaled.transform), { x: 80, y: 40 })
    const after = applyMatrix(matrixForTransform(baked.transform), { x: 160, y: 60 })
    expect(after.x).toBeCloseTo(before.x)
    expect(after.y).toBeCloseTo(before.y)
  })

  it('each axis is baked on its own: a zero scale stays and the other axis still bakes', () => {
    const shape = newShapeNode('star-5', { x: 100, y: 100, width: 80, height: 40 })
    const flat: ShapeNode = { ...shape, transform: { ...shape.transform, scaleX: 2, scaleY: 0 } }
    const baked = bakeShapeScale(flat)
    expect(baked).toMatchObject({ width: 160, height: 40 })
    expect(baked.transform).toMatchObject({ scaleX: 1, scaleY: 0 })
    for (const [x, after] of [
      [0, 0],
      [80, 160],
    ] as const) {
      const before = applyMatrix(matrixForTransform(flat.transform), { x, y: 0 })
      const now = applyMatrix(matrixForTransform(baked.transform), { x: after, y: 0 })
      expect(now.x).toBeCloseTo(before.x)
      expect(now.y).toBeCloseTo(before.y)
    }
  })

  it('a yellow handle sets the shape adjustment', () => {
    const arrow = newShapeNode('arrow-right', { x: 0, y: 0, width: 200, height: 100 })
    const handles = shapeHandles(arrow)
    expect(handles.length).toBeGreaterThan(0)
    const [first] = handles
    // the arrow's shaft handle moves up and down
    const adjust = adjustFromHandle(arrow, first!.name, { x: first!.x, y: first!.y + 10 })
    expect(adjust).not.toBeNull()
    const moved = redrawShape(arrow, { adjust: adjust! })
    expect(moved.adjust).toEqual(adjust)
    expect(moved.d).not.toBe(arrow.d)
    expect(shapeHandles(moved)).not.toEqual(handles)
    // a shape without adjustments has no handles
    expect(shapeHandles(newShapeNode('heart', { x: 0, y: 0, width: 50, height: 50 }))).toEqual([])
  })

  it('a skewed shape covers the same box once its scale is baked', () => {
    const shape = newShapeNode('rounded-rect', { x: 100, y: 100, width: 80, height: 40 })
    const scaled: ShapeNode = {
      ...shape,
      transform: { ...shape.transform, rotation: 30, skewX: 20, scaleX: 2, scaleY: 0.5 },
    }
    const baked = bakeShapeScale(scaled)
    expect(baked).toMatchObject({ width: 160, height: 20 })
    for (const [u, v] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ] as const) {
      const before = applyMatrix(matrixForTransform(scaled.transform), { x: u * 80, y: v * 40 })
      const after = applyMatrix(matrixForTransform(baked.transform), { x: u * 160, y: v * 20 })
      expect(after.x).toBeCloseTo(before.x)
      expect(after.y).toBeCloseTo(before.y)
    }
  })

  it('a name that is no entry of the gallery has no handles', () => {
    // an inherited property name is no shape
    const shape = {
      ...newShapeNode('arrow-right', { x: 0, y: 0, width: 10, height: 10 }),
      shapeId: 'constructor',
    }
    expect(shapeHandles(shape)).toEqual([])
    expect(adjustFromHandle(shape, 'adj1', { x: 0, y: 0 })).toBeNull()
    expect(redrawShape(shape, { width: 20 })).toBe(shape)
  })

  it('another shape with its own adjustments keeps them', () => {
    const heart = newShapeNode('heart', { x: 0, y: 0, width: 50, height: 50 })
    const rounded = redrawShape(heart, { shapeId: 'rounded-rect', adjust: { adj: 50000 } })
    expect(rounded.adjust).toEqual({ adj: 50000 })
    expect(rounded.d).toBe(shapeOutline('rounded-rect', 50, 50, { adj: 50000 }).d)
    // without adjustments the old shape's go
    const arrow = newShapeNode('arrow-right', { x: 0, y: 0, width: 50, height: 50 })
    const moved = redrawShape(redrawShape(arrow, { adjust: { adj1: 1, adj2: 2 } }), {
      shapeId: 'heart',
    })
    expect(moved.adjust).toBeUndefined()
  })

  it('a shape this gallery does not know keeps its outline', () => {
    const shape = {
      ...newShapeNode('rect', { x: 0, y: 0, width: 10, height: 10 }),
      shapeId: 'later-shape',
    }
    expect(redrawShape(shape, { width: 50 })).toBe(shape)
    expect(bakeShapeScale({ ...shape, transform: { ...shape.transform, scaleX: 2 } }).width).toBe(
      10,
    )
  })

  it('a shape size stays within MAX_SHAPE_SIZE and the redraw maths stays finite', () => {
    const wide = newShapeNode('rect', { x: 0, y: 0, width: 1e9, height: 10 })
    expect(wide.width).toBe(MAX_SHAPE_SIZE)
    // a huge but finite layer (an older file) redraws with a finite pivot
    const huge = { ...wide, width: 1e160, transform: { ...wide.transform, anchorX: 5e159 } }
    const taller = redrawShape(huge, { height: 20 })
    expect(taller.width).toBe(MAX_SHAPE_SIZE)
    expect(Number.isFinite(taller.transform.anchorX)).toBe(true)
    expect(taller.transform.anchorX).toBeCloseTo(MAX_SHAPE_SIZE / 2)
    const baked = bakeShapeScale({ ...wide, transform: { ...wide.transform, scaleX: 1e9 } })
    expect(baked.width).toBe(MAX_SHAPE_SIZE)
    expect(Object.values(baked.transform).every(Number.isFinite)).toBe(true)
  })
})
