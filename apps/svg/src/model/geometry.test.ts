// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  createEllipse,
  createForeign,
  createGroup,
  createLine,
  createPath,
  createRect,
} from './factories'
import {
  compensateTransformForAnchor,
  decomposeMatrix,
  getNodeLocalBBox,
  getNodeOwnBBox,
  getNodeWorldBBox,
  isIdentityTransform,
  matrixForTransform,
  multiplyMatrices,
  parentIndex,
} from './geometry'
import type { Matrix } from './geometry'
import type { Project, SceneNode, Transform } from './types'

function projectWith(nodes: SceneNode[], rootIds: string[]): Project {
  return {
    schema: 1,
    id: 'geometry-project',
    name: 'Geometry test',
    width: 800,
    height: 600,
    background: '#ffffff',
    fps: 30,
    duration: 3000,
    nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
    rootIds,
    tracks: [],
  }
}

describe('own boxes (review 2026-12-05)', () => {
  it('a path of 200,000 line segments has its box (no argument spread)', () => {
    const d = `M 0 0 ${Array.from({ length: 200_000 }, (_, i) => `L ${i % 1000} ${i}`).join(' ')}`
    const path = createPath({ id: 'long', d })
    expect(getNodeLocalBBox(path)).toEqual({ x: 0, y: 0, width: 999, height: 199_999 })
  })

  it('the painted box holds the stroke: half its width, a miter up to its limit', () => {
    const stroke = (width: number, join: 'miter' | 'round', cap: 'butt' | 'square') => ({
      paint: { kind: 'solid' as const, color: '#000000' },
      width,
      cap,
      join,
      dash: [],
      dashOffset: 0,
    })
    const bar = createLine({ id: 'bar', x2: 10, y2: 0, stroke: stroke(1000, 'round', 'butt') })
    const project = projectWith([bar], ['bar'])
    expect(getNodeOwnBBox(project, 'bar')).toEqual({ x: 0, y: 0, width: 10, height: 0 })
    const painted = getNodeOwnBBox(project, 'bar', { painted: true })
    expect(painted.y).toBeLessThanOrEqual(-500)
    expect(painted.y + painted.height).toBeGreaterThanOrEqual(500)
    // a miter join reaches up to 4 half widths (SVG's default miter limit)
    const mitered = createRect({
      id: 'box',
      width: 10,
      height: 10,
      stroke: stroke(2, 'miter', 'butt'),
    })
    expect(
      getNodeOwnBBox(projectWith([mitered], ['box']), 'box', { painted: true }).x,
    ).toBeLessThanOrEqual(-4)
    // review 2026-12-06: the node's own stroke-miterlimit, and its end markers (four stroke
    // widths across, a bar marker 2 stroke widths each side of the line)
    const sharp = {
      ...createPath({
        id: 'tip',
        d: 'M10 1.25 L0 0 L10 -1.25',
        stroke: stroke(100, 'miter', 'butt'),
      }),
      attrs: { 'stroke-miterlimit': '10' },
    }
    expect(
      getNodeOwnBBox(projectWith([sharp], ['tip']), 'tip', { painted: true }).x,
    ).toBeLessThanOrEqual(-500)
    const marked = { ...bar, stroke: stroke(200, 'round', 'butt'), markerEnd: 'bar' as const }
    expect(
      getNodeOwnBBox(projectWith([marked], ['bar']), 'bar', { painted: true }).y,
    ).toBeLessThanOrEqual(-400)
    // a group's box holds its children's paint, scaled with them
    const scaled = {
      ...bar,
      transform: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 2, anchorX: 0, anchorY: 0 },
    }
    const holder = createGroup({ id: 'g', children: ['bar'] })
    expect(
      getNodeOwnBBox(projectWith([holder, scaled], ['g']), 'g', { painted: true }).y,
    ).toBeLessThanOrEqual(-1000)
  })
})

describe('getNodeWorldBBox', () => {
  it('applies translation and scale around the local anchor', () => {
    const rect = createRect({
      id: 'rect',
      width: 100,
      height: 50,
      transform: {
        x: 10,
        y: 20,
        scaleX: 2,
        scaleY: 3,
        anchorX: 0,
        anchorY: 0,
      },
    })
    const project = projectWith([rect], [rect.id])

    expect(getNodeWorldBBox(project, rect.id)).toEqual({
      x: 10,
      y: 20,
      width: 200,
      height: 150,
    })
  })

  it('accounts for rotation around an anchor', () => {
    const rect = createRect({
      id: 'rect',
      width: 100,
      height: 50,
      transform: { x: 10, y: 20, rotation: 90 },
    })
    const project = projectWith([rect], [rect.id])
    const bbox = getNodeWorldBBox(project, rect.id)

    expect(bbox.x).toBeCloseTo(35)
    expect(bbox.y).toBeCloseTo(-5)
    expect(bbox.width).toBeCloseTo(50)
    expect(bbox.height).toBeCloseTo(100)
  })

  it('combines nested group and child transforms', () => {
    const child = createRect({
      id: 'child',
      width: 30,
      height: 40,
      transform: { x: 10, y: 20, anchorX: 0, anchorY: 0 },
    })
    const group = createGroup({
      id: 'group',
      children: [child.id],
      transform: { x: 100, y: 50 },
    })
    const project = projectWith([group, child], [group.id])

    expect(getNodeWorldBBox(project, child.id)).toEqual({
      x: 110,
      y: 70,
      width: 30,
      height: 40,
    })
    expect(getNodeWorldBBox(project, group.id)).toEqual({
      x: 110,
      y: 70,
      width: 30,
      height: 40,
    })
  })

  it('returns an empty box for an unknown node', () => {
    expect(getNodeWorldBBox(projectWith([], []), 'missing')).toEqual({
      x: 0,
      y: 0,
      width: 0,
      height: 0,
    })
  })
})

describe('compensateTransformForAnchor', () => {
  it('preserves the transform matrix when the anchor changes', () => {
    const transform = {
      x: 35,
      y: -12,
      rotation: 37,
      scaleX: 1.4,
      scaleY: 0.65,
      anchorX: 50,
      anchorY: 30,
    }
    const before = matrixForTransform(transform)
    const compensated = compensateTransformForAnchor(transform, 12, -8)
    const after = matrixForTransform(compensated)

    expect(compensated.anchorX).toBe(12)
    expect(compensated.anchorY).toBe(-8)
    expect(compensated.x).not.toBe(transform.x)
    expect(compensated.y).not.toBe(transform.y)
    for (const component of ['a', 'b', 'c', 'd', 'e', 'f'] as const) {
      expect(after[component]).toBeCloseTo(before[component])
    }
  })
})

function translationMatrix(x: number, y: number): Matrix {
  return { a: 1, b: 0, c: 0, d: 1, e: x, f: y }
}

function rotationMatrix(degrees: number): Matrix {
  const radians = (degrees * Math.PI) / 180
  return {
    a: Math.cos(radians),
    b: Math.sin(radians),
    c: -Math.sin(radians),
    d: Math.cos(radians),
    e: 0,
    f: 0,
  }
}

function scalingMatrix(x: number, y: number): Matrix {
  return { a: x, b: 0, c: 0, d: y, e: 0, f: 0 }
}

function skewMatrix(degrees: number): Matrix {
  return { a: 1, b: 0, c: Math.tan((degrees * Math.PI) / 180), d: 1, e: 0, f: 0 }
}

/** translate(x y) translate(anchor) rotate(r) scale(sx sy) skewX(k) translate(-anchor) */
function referenceMatrix(transform: Transform): Matrix {
  return [
    translationMatrix(transform.x, transform.y),
    translationMatrix(transform.anchorX, transform.anchorY),
    rotationMatrix(transform.rotation),
    scalingMatrix(transform.scaleX, transform.scaleY),
    skewMatrix(transform.skewX ?? 0),
    translationMatrix(-transform.anchorX, -transform.anchorY),
  ].reduce(multiplyMatrices)
}

function expectMatrixClose(actual: Matrix, expected: Matrix, precision = 9): void {
  for (const key of ['a', 'b', 'c', 'd', 'e', 'f'] as const) {
    expect(actual[key]).toBeCloseTo(expected[key], precision)
  }
}

function randomGenerator(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

describe('matrixForTransform with skew', () => {
  it('composes translate, rotate, scale and skewX in that order', () => {
    const transform: Transform = {
      x: 12,
      y: -8,
      rotation: 35,
      scaleX: 2,
      scaleY: 1.5,
      anchorX: 6,
      anchorY: 9,
      skewX: 20,
    }
    expectMatrixClose(matrixForTransform(transform), referenceMatrix(transform))
  })

  it('is unchanged when skewX is zero or missing', () => {
    const base: Transform = {
      x: 4,
      y: 5,
      rotation: 18,
      scaleX: 1.4,
      scaleY: 0.6,
      anchorX: 3,
      anchorY: 2,
    }
    expect(matrixForTransform({ ...base, skewX: 0 })).toEqual(matrixForTransform(base))
  })

  it('keeps compensateTransformForAnchor exact for skewed transforms', () => {
    const transform: Transform = {
      x: 10,
      y: 20,
      rotation: -25,
      scaleX: 1.2,
      scaleY: 2,
      anchorX: 0,
      anchorY: 0,
      skewX: 30,
    }
    const compensated = compensateTransformForAnchor(transform, 40, 15)
    expect(compensated.anchorX).toBe(40)
    expect(compensated.anchorY).toBe(15)
    expectMatrixClose(matrixForTransform(compensated), matrixForTransform(transform))
  })
})

describe('decomposeMatrix', () => {
  it('reads translation, rotation and scale from a matrix without skew', () => {
    const transform: Transform = {
      x: 7,
      y: -3,
      rotation: 42,
      scaleX: 2,
      scaleY: 3,
      anchorX: 0,
      anchorY: 0,
    }
    const result = decomposeMatrix(matrixForTransform(transform))
    expect(result.exact).toBe(true)
    expect(result.transform.skewX ?? 0).toBe(0)
    expect(result.transform.x).toBeCloseTo(7, 6)
    expect(result.transform.y).toBeCloseTo(-3, 6)
    expect(result.transform.rotation).toBeCloseTo(42, 6)
    expect(result.transform.scaleX).toBeCloseTo(2, 6)
    expect(result.transform.scaleY).toBeCloseTo(3, 6)
    expect(result.transform.anchorX).toBe(0)
    expect(result.transform.anchorY).toBe(0)
  })

  it('extracts a pure horizontal skew exactly', () => {
    const result = decomposeMatrix({ a: 1, b: 0, c: 0.5, d: 1, e: 10, f: 20 })
    expect(result.exact).toBe(true)
    expect(result.transform.skewX).toBeCloseTo(26.5650512, 6)
    expect(result.transform.rotation).toBeCloseTo(0, 9)
    expect(result.transform.scaleX).toBeCloseTo(1, 9)
    expect(result.transform.scaleY).toBeCloseTo(1, 9)
    expect(result.transform.x).toBe(10)
    expect(result.transform.y).toBe(20)
  })

  it('falls back to the approximation for a singular matrix', () => {
    const result = decomposeMatrix({ a: 0, b: 0, c: 2, d: 3, e: 4, f: 5 })
    expect(result.exact).toBe(false)
    expect(result.transform.rotation).toBe(0)
    expect(result.transform.scaleX).toBe(0)
    expect(result.transform.scaleY).toBeCloseTo(Math.hypot(2, 3), 6)
  })

  it('reconstructs 200 random affine matrices within 1e-6', () => {
    const random = randomGenerator(20260904)
    for (let index = 0; index < 200; index += 1) {
      const source: Transform = {
        x: random() * 400 - 200,
        y: random() * 400 - 200,
        rotation: random() * 360 - 180,
        scaleX: (random() * 2.9 + 0.1) * (random() < 0.5 ? -1 : 1),
        scaleY: (random() * 2.9 + 0.1) * (random() < 0.5 ? -1 : 1),
        anchorX: 0,
        anchorY: 0,
        skewX: random() * 160 - 80,
      }
      const matrix = matrixForTransform(source)
      const result = decomposeMatrix(matrix)
      expect(result.exact).toBe(true)
      expectMatrixClose(matrixForTransform(result.transform), matrix, 6)
    }
  })
})

describe('isIdentityTransform', () => {
  it('ignores the anchor and reports the neutral transform', () => {
    expect(
      isIdentityTransform({
        x: 0,
        y: 0,
        rotation: 0,
        scaleX: 1,
        scaleY: 1,
        anchorX: 40,
        anchorY: 12,
      }),
    ).toBe(true)
    expect(
      isIdentityTransform({
        x: 0,
        y: 0,
        rotation: 0,
        scaleX: 1,
        scaleY: 1,
        anchorX: 0,
        anchorY: 0,
        skewX: 0,
      }),
    ).toBe(true)
  })

  it('rejects any non-neutral component', () => {
    const base: Transform = {
      x: 0,
      y: 0,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      anchorX: 0,
      anchorY: 0,
    }
    expect(isIdentityTransform({ ...base, x: 1 })).toBe(false)
    expect(isIdentityTransform({ ...base, y: 1 })).toBe(false)
    expect(isIdentityTransform({ ...base, rotation: 90 })).toBe(false)
    expect(isIdentityTransform({ ...base, scaleX: 2 })).toBe(false)
    expect(isIdentityTransform({ ...base, scaleY: -1 })).toBe(false)
    expect(isIdentityTransform({ ...base, skewX: 15 })).toBe(false)
  })
})

describe('getNodeWorldBBox for foreign nodes', () => {
  it('transforms the measured box by the world matrix', () => {
    const foreign = createForeign({
      id: 'foreign',
      bbox: { x: 4, y: 2, width: 10, height: 6 },
      transform: { x: 10, y: 20, scaleX: 2, scaleY: 3, anchorX: 0, anchorY: 0 },
    })
    const project = projectWith([foreign], [foreign.id])

    expect(getNodeWorldBBox(project, foreign.id)).toEqual({ x: 18, y: 26, width: 20, height: 18 })
  })

  it('collapses to the transformed origin when the box is unknown', () => {
    const foreign = createForeign({
      id: 'foreign',
      bbox: null,
      transform: { x: 7, y: 9, anchorX: 0, anchorY: 0 },
    })
    const project = projectWith([foreign], [foreign.id])

    expect(getNodeWorldBBox(project, foreign.id)).toEqual({ x: 7, y: 9, width: 0, height: 0 })
  })
})

describe('getNodeLocalBBox', () => {
  it("is the shape's own box, without its transform", () => {
    expect(
      getNodeLocalBBox(createRect({ width: 40, height: 20, transform: { x: 100, rotation: 30 } })),
    ).toEqual({ x: 0, y: 0, width: 40, height: 20 })
    expect(getNodeLocalBBox(createEllipse({ rx: 30, ry: 10 }))).toEqual({
      x: -30,
      y: -10,
      width: 60,
      height: 20,
    })
    expect(getNodeLocalBBox(createGroup())).toBeNull()
  })
})

describe('many world boxes', () => {
  it('a world box from the parent index never searches the document for a parent', () => {
    const child = createRect({ id: 'child', transform: { x: 5, y: 5 } as Transform })
    const group = {
      ...createGroup({ id: 'group', transform: { x: 10, y: 0 } as Transform }),
      children: ['child'],
    }
    const project = projectWith([group, child, createRect({ id: 'root' })], ['group', 'root'])
    const parents = parentIndex(project)
    const expected = [getNodeWorldBBox(project, 'child'), getNodeWorldBBox(project, 'root')]
    let searches = 0
    const counted = {
      ...project,
      nodes: new Proxy(project.nodes, {
        ownKeys(target) {
          searches += 1
          return Reflect.ownKeys(target)
        },
      }),
    }
    expect([
      getNodeWorldBBox(counted, 'child', parents),
      getNodeWorldBBox(counted, 'root', parents),
    ]).toEqual(expected)
    expect(searches).toBe(0)
  })
})
