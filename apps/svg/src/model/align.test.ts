// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { createGroup, createRect } from './factories'
import { alignNodes, distributeNodes } from './align'
import { getNodeWorldBBox } from './geometry'
import type { Project, SceneNode } from './types'

function projectWith(nodes: SceneNode[], rootIds: string[]): Project {
  return {
    version: 1,
    id: 'align-project',
    name: 'Align test',
    width: 800,
    height: 600,
    background: '#fff',
    fps: 30,
    duration: 3000,
    nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
    rootIds,
    tracks: [],
  }
}

describe('alignNodes', () => {
  it('aligns bounds while retaining immutable input', () => {
    const a = createRect({ id: 'a', width: 20, height: 20, transform: { x: 10, y: 30 } })
    const b = createRect({ id: 'b', width: 40, height: 20, transform: { x: 70, y: 80 } })
    const project = projectWith([a, b], ['a', 'b'])
    const aligned = alignNodes(project, ['a', 'b'], 'left')

    expect(getNodeWorldBBox(aligned, 'a').x).toBe(10)
    expect(getNodeWorldBBox(aligned, 'b').x).toBe(10)
    expect(project.nodes.b.transform.x).toBe(70)
  })

  it('converts world movement through a parent transform', () => {
    const a = createRect({ id: 'a', width: 10, height: 10, transform: { x: 5 } })
    const b = createRect({ id: 'b', width: 10, height: 10, transform: { x: 30 } })
    const group = createGroup({
      id: 'group',
      children: ['a', 'b'],
      transform: { x: 100, scaleX: 2 },
    })
    const aligned = alignNodes(projectWith([group, a, b], ['group']), ['a', 'b'], 'right')

    expect(getNodeWorldBBox(aligned, 'a').x + getNodeWorldBBox(aligned, 'a').width).toBeCloseTo(
      getNodeWorldBBox(aligned, 'b').x + getNodeWorldBBox(aligned, 'b').width,
    )
  })
})

describe('alignNodes with one layer', () => {
  it('one layer aligns to the artboard', () => {
    const a = createRect({ id: 'a', width: 20, height: 40, transform: { x: 10, y: 30 } })
    const project = projectWith([a], ['a'])
    const box = (mode: Parameters<typeof alignNodes>[2]) =>
      getNodeWorldBBox(alignNodes(project, ['a'], mode), 'a')

    expect(box('left').x).toBe(0)
    expect(box('centerX').x).toBe(390)
    expect(box('right').x).toBe(780)
    expect(box('top').y).toBe(0)
    expect(box('centerY').y).toBe(280)
    expect(box('bottom').y).toBe(560)
  })
})

describe('distributeNodes', () => {
  it('spaces three or more centers evenly on either axis', () => {
    const nodes = [0, 1, 2, 3].map((index) =>
      createRect({
        id: String(index),
        width: 10,
        height: 10,
        transform: { x: [0, 80, 30, 120][index], y: [0, 90, 20, 60][index] },
      }),
    )
    const project = projectWith(
      nodes,
      nodes.map((node) => node.id),
    )
    const horizontal = distributeNodes(
      project,
      nodes.map((node) => node.id),
      'horizontal',
    )
    const centers = nodes
      .map((node) => {
        const box = getNodeWorldBBox(horizontal, node.id)
        return box.x + box.width / 2
      })
      .sort((a, b) => a - b)

    expect(centers[1] - centers[0]).toBeCloseTo(centers[2] - centers[1])
    expect(centers[2] - centers[1]).toBeCloseTo(centers[3] - centers[2])
  })
})
