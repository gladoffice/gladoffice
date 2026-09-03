import { describe, expect, it } from 'vitest'
import { createGroup, createRect } from './factories'
import { compensateTransformForAnchor, getNodeWorldBBox, matrixForTransform } from './geometry'
import type { Project, SceneNode } from './types'

function projectWith(nodes: SceneNode[], rootIds: string[]): Project {
  return {
    version: 1,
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
