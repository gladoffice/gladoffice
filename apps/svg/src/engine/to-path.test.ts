// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  createEllipse,
  createForeign,
  createGroup,
  createImage,
  createLine,
  createPath,
  createPolygon,
  createRect,
  createText,
} from '../model/factories'
import { getNodeWorldBBox } from '../model/geometry'
import type { Project, SceneNode } from '../model/types'
import { normalizePathData } from './path-edit'
import { isConvertibleToPath, shapeToPathData } from './to-path'

function projectWith(node: SceneNode): Project {
  return {
    schema: 1,
    id: 'to-path',
    name: 'To path',
    width: 400,
    height: 400,
    background: '#ffffff',
    fps: 30,
    duration: 1000,
    nodes: { [node.id]: node },
    rootIds: [node.id],
    tracks: [],
  }
}

function expectSamePathBounds(node: SceneNode): void {
  if (!isConvertibleToPath(node)) throw new Error('node is not convertible')
  const path = createPath({ id: 'converted', d: shapeToPathData(node) })
  const shapeBounds = getNodeWorldBBox(projectWith(node), node.id)
  const pathBounds = getNodeWorldBBox(projectWith(path), path.id)

  expect(pathBounds.x).toBeCloseTo(shapeBounds.x, 3)
  expect(pathBounds.y).toBeCloseTo(shapeBounds.y, 3)
  expect(pathBounds.width).toBeCloseTo(shapeBounds.width, 3)
  expect(pathBounds.height).toBeCloseTo(shapeBounds.height, 3)
}

describe('isConvertibleToPath', () => {
  it('accepts the four geometric shapes and rejects everything else', () => {
    expect(isConvertibleToPath(createRect())).toBe(true)
    expect(isConvertibleToPath(createEllipse())).toBe(true)
    expect(isConvertibleToPath(createLine())).toBe(true)
    expect(isConvertibleToPath(createPolygon())).toBe(true)
    expect(isConvertibleToPath(createGroup())).toBe(false)
    expect(isConvertibleToPath(createPath())).toBe(false)
    expect(isConvertibleToPath(createText())).toBe(false)
    expect(isConvertibleToPath(createImage())).toBe(false)
    expect(isConvertibleToPath(createForeign())).toBe(false)
  })
})

describe('shapeToPathData', () => {
  it('writes a square rectangle as four lines', () => {
    const rect = createRect({ width: 120, height: 80, rx: 0 })
    expect(shapeToPathData(rect)).toBe('M0 0 L120 0 L120 80 L0 80 Z')
    expectSamePathBounds(rect)
  })

  it('writes rounded rectangle corners as cubic arcs', () => {
    const rect = createRect({ width: 120, height: 80, rx: 20 })
    const d = shapeToPathData(rect)

    expect(d.startsWith('M20 0 L100 0 C')).toBe(true)
    expect(d.endsWith('Z')).toBe(true)
    expect(d.match(/C/g)).toHaveLength(4)
    expectSamePathBounds(rect)
  })

  it('clamps each corner radius to half of its own side, as SVG does', () => {
    const rect = createRect({ width: 40, height: 20, rx: 100 })
    // rx to 20, the absent ry (= rx) to 10
    expect(shapeToPathData(rect)).toMatch(/^M\s*20 0[ CL]/)
    expectSamePathBounds(rect)
  })

  it('writes an ellipse as four cubic arcs starting at (rx, 0)', () => {
    const ellipse = createEllipse({ rx: 60, ry: 40 })
    const d = shapeToPathData(ellipse)

    expect(d.startsWith('M60 0 C')).toBe(true)
    expect(d.match(/C/g)).toHaveLength(4)
    expect(d.endsWith('Z')).toBe(true)
    expect(d).toContain(' 0 40 ')
    expect(d).toContain(' -60 0 ')
    expectSamePathBounds(ellipse)
  })

  it('writes a line as a single segment from the origin', () => {
    const line = createLine({ x2: 30, y2: -15 })
    expect(shapeToPathData(line)).toBe('M0 0 L30 -15')
    expectSamePathBounds(line)
  })

  it('writes polygons open or closed', () => {
    const closed = createPolygon({
      points: [
        { x: 0, y: 80 },
        { x: 50, y: 0 },
        { x: 100, y: 80 },
      ],
      closed: true,
    })
    const open = createPolygon({
      points: [
        { x: 0, y: 0 },
        { x: 10, y: 20 },
      ],
      closed: false,
    })

    expect(shapeToPathData(closed)).toBe('M0 80 L50 0 L100 80 Z')
    expect(shapeToPathData(open)).toBe('M0 0 L10 20')
    expectSamePathBounds(closed)
    expectSamePathBounds(open)
  })

  it('keeps a polygon with fewer than two points parsable', () => {
    expect(shapeToPathData(createPolygon({ points: [], closed: true }))).toBe('M0 0')
    expect(shapeToPathData(createPolygon({ points: [{ x: 5, y: 7 }], closed: true }))).toBe('M5 7')
    expect(normalizePathData(shapeToPathData(createPolygon({ points: [], closed: true })))).toBe(
      'M0 0',
    )
  })

  it('emits path data that is already normalised', () => {
    const shapes = [
      createRect({ width: 120, height: 80, rx: 0 }),
      createRect({ width: 120, height: 80, rx: 17.3 }),
      createEllipse({ rx: 60, ry: 40 }),
      createLine({ x2: 30, y2: -15 }),
      createPolygon({ closed: true }),
      createPolygon({ closed: false }),
      createPolygon({ points: [], closed: true }),
      createPolygon({ points: [{ x: 5, y: 7 }], closed: false }),
    ]
    for (const shape of shapes) {
      const d = shapeToPathData(shape)
      expect(normalizePathData(d)).toBe(d)
    }
  })
})
