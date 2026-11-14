// SPDX-License-Identifier: Apache-2.0
// Stacking order commands (docs/spec/svg-editor.md, Standard commands).
import { describe, expect, it } from 'vitest'
import { group, makeProject, rect } from '../bones/testing'
import { ArrangeCommand } from './structure-commands'

const project = () =>
  makeProject({
    bones: [],
    nodes: [
      rect('a', {}),
      rect('b', {}),
      rect('c', {}),
      rect('d', {}),
      group('g', ['x', 'y', 'z'], {}),
      rect('x', {}),
      rect('y', {}),
      rect('z', {}),
    ],
    rootIds: ['a', 'b', 'c', 'd', 'g'],
  })

describe('ArrangeCommand', () => {
  it('bring forward, send backward, to front and to back reorder within the parent', () => {
    const start = project()
    expect(ArrangeCommand(['b'], 'forward').apply(start).rootIds).toEqual(['a', 'c', 'b', 'd', 'g'])
    expect(ArrangeCommand(['c'], 'backward').apply(start).rootIds).toEqual([
      'a',
      'c',
      'b',
      'd',
      'g',
    ])
    expect(ArrangeCommand(['a', 'c'], 'front').apply(start).rootIds).toEqual([
      'b',
      'd',
      'g',
      'a',
      'c',
    ])
    expect(ArrangeCommand(['b', 'd'], 'back').apply(start).rootIds).toEqual([
      'b',
      'd',
      'a',
      'c',
      'g',
    ])
    // two neighbours move together and keep their order
    expect(ArrangeCommand(['b', 'c'], 'forward').apply(start).rootIds).toEqual([
      'a',
      'd',
      'b',
      'c',
      'g',
    ])
    // a child moves inside its own group only
    const inside = ArrangeCommand(['x'], 'front').apply(start)
    expect(inside.rootIds).toEqual(start.rootIds)
    expect(inside.nodes.g.type === 'group' && inside.nodes.g.children).toEqual(['y', 'z', 'x'])
  })

  it('changes nothing when the layer is already at that end', () => {
    const start = project()
    expect(ArrangeCommand(['g'], 'forward').apply(start)).toBe(start)
    expect(ArrangeCommand(['a'], 'back').apply(start)).toBe(start)
    expect(ArrangeCommand(['a', 'b'], 'backward').apply(start)).toBe(start)
  })
})
