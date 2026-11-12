// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  bone,
  boneTrack,
  expectPoint,
  group,
  makeProject,
  rect,
  rotateAbout,
} from '../bones/testing'
import { applyMatrix, getNodeWorldMatrix } from '../model/geometry'
import { createPath, createRect } from '../model/factories'
import { displayProjectAt, nodeWithOverrides } from './apply'

describe('nodeWithOverrides', () => {
  it('purely merges transform, opacity, solid paint, and stroke fields', () => {
    const node = createRect({
      fill: { kind: 'solid', color: '#000000' },
      stroke: {
        paint: { kind: 'solid', color: '#111111' },
        width: 2,
        cap: 'round',
        join: 'round',
        dash: [4, 2],
        dashOffset: 0,
      },
    })
    const result = nodeWithOverrides(node, {
      x: 12,
      y: 14,
      rotation: 30,
      scaleX: 2,
      scaleY: 3,
      opacity: 0.4,
      fillColor: '#ff0000',
      strokeColor: '#00ff00',
      strokeWidth: 7,
      dashOffset: 5,
    })

    expect(result).toMatchObject({
      transform: { x: 12, y: 14, rotation: 30, scaleX: 2, scaleY: 3 },
      opacity: 0.4,
      fill: { kind: 'solid', color: '#ff0000' },
      stroke: { paint: { kind: 'solid', color: '#00ff00' }, width: 7, dashOffset: 5 },
    })
    expect(node.fill).toEqual({ kind: 'solid', color: '#000000' })
    expect(node.transform.x).toBe(0)
  })

  it('applies path data only to path nodes and ignores inapplicable values', () => {
    const path = createPath({ d: 'M0 0 L10 10' })
    expect(nodeWithOverrides(path, { pathD: 'M5 5 L15 15' })).toMatchObject({ d: 'M5 5 L15 15' })
    const rect = createRect({ fill: { kind: 'none' }, stroke: null })
    expect(nodeWithOverrides(rect, { pathD: 'M0 0', fillColor: '#fff', strokeWidth: 4 })).toBe(rect)
  })

  it('returns the original node without applicable overrides', () => {
    const node = createRect()
    expect(nodeWithOverrides(node, undefined)).toBe(node)
    expect(nodeWithOverrides(node, { x: 'wrong type' })).toBe(node)
  })
})

describe('displayProjectAt', () => {
  it('returns the same project when nothing is animated or attached', () => {
    const project = makeProject({ bones: [], nodes: [rect('a', { x: 5 })] })
    expect(displayProjectAt(project, 300)).toBe(project)
    const unbound = makeProject({ bones: [bone('b', null, 0, 0)], nodes: [rect('a', { x: 5 })] })
    expect(displayProjectAt(unbound, 300)).toBe(unbound)
  })

  it('folds the bone matrix into an attached part inside an animated group', () => {
    const project = makeProject({
      bones: [bone('arm', null, 100, 100, 0, 50)],
      nodes: [
        group('g', ['part'], { x: 0, y: 0, scaleX: 2, scaleY: 1, skewX: 0 }),
        rect('part', { x: 60, y: 90, rotation: 15 }, 'arm'),
      ],
      tracks: [
        boneTrack('arm', 'rotation', [
          [0, 0],
          [1000, 60],
        ]),
        {
          ...boneTrack('g', 'x', [
            [0, 0],
            [1000, 20],
          ]),
          nodeId: 'g',
          boneId: undefined,
        },
      ],
    })
    const shown = displayProjectAt(project, 1000)
    // Where the part is without bones at that time (the group has moved by 20).
    const sampledGroupX = 20
    const without = {
      ...project,
      nodes: {
        ...project.nodes,
        g: { ...project.nodes.g, transform: { ...project.nodes.g.transform, x: sampledGroupX } },
      },
    }
    for (const point of [
      { x: 0, y: 0 },
      { x: 40, y: 20 },
    ]) {
      const before = applyMatrix(getNodeWorldMatrix(without, 'part'), point)
      expectPoint(
        applyMatrix(getNodeWorldMatrix(shown, 'part'), point),
        rotateAbout(before, { x: 100, y: 100 }, 60),
      )
    }
    expect(shown.nodes.part.transform.anchorX).toBe(project.nodes.part.transform.anchorX)
    expect(project.nodes.part.transform.x).toBe(60)
  })
})
