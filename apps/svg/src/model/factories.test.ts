// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_STROKE,
  createBlankProject,
  createDefaultProject,
  createEllipse,
  createForeign,
  createGroup,
  createImage,
  createLine,
  createPath,
  createPolygon,
  createRect,
  createText,
} from './factories'

describe('node factories', () => {
  it('fills defaults while preserving partial node and transform values', () => {
    const rect = createRect({
      id: 'rect-a',
      name: 'Hero panel',
      width: 240,
      height: 100,
      transform: { x: 34, rotation: 12 },
    })

    expect(rect).toMatchObject({
      id: 'rect-a',
      name: 'Hero panel',
      type: 'rect',
      visible: true,
      locked: false,
      opacity: 1,
      width: 240,
      height: 100,
      rx: 0,
      transform: {
        x: 34,
        y: 0,
        rotation: 12,
        scaleX: 1,
        scaleY: 1,
        anchorX: 120,
        anchorY: 50,
      },
    })
  })

  it('creates a foreign node with neutral paint and preserved markup', () => {
    expect(createForeign()).toMatchObject({
      type: 'foreign',
      name: 'Foreign',
      tag: 'g',
      markup: '<g/>',
      bbox: null,
      fill: { kind: 'none' },
      stroke: null,
    })
    expect(
      createForeign({
        id: 'use-1',
        tag: 'use',
        markup: '<use href="#a" x="50"/>',
        bbox: { x: 1, y: 2, width: 3, height: 4 },
        attrs: { id: 'a', 'clip-path': 'url(#c)' },
        preservedChildren: '<title>Kept</title>',
      }),
    ).toMatchObject({
      id: 'use-1',
      type: 'foreign',
      tag: 'use',
      markup: '<use href="#a" x="50"/>',
      bbox: { x: 1, y: 2, width: 3, height: 4 },
      attrs: { id: 'a', 'clip-path': 'url(#c)' },
      preservedChildren: '<title>Kept</title>',
    })
  })

  it('creates every scene node kind', () => {
    const nodes = [
      createGroup(),
      createRect(),
      createEllipse(),
      createLine(),
      createPolygon(),
      createPath(),
      createText(),
      createImage(),
      createForeign(),
    ]

    expect(nodes.map((node) => node.type)).toEqual([
      'group',
      'rect',
      'ellipse',
      'line',
      'polygon',
      'path',
      'text',
      'image',
      'foreign',
    ])
    expect(new Set(nodes.map((node) => node.id)).size).toBe(nodes.length)
  })
})

describe('createDefaultProject', () => {
  it('creates the required seeded project', () => {
    const project = createDefaultProject()
    const nodes = Object.values(project.nodes)

    expect(project).toMatchObject({
      version: 1,
      width: 800,
      height: 600,
      fps: 30,
      duration: 3000,
      tracks: [],
    })
    expect(nodes.filter((node) => node.type === 'rect')).toHaveLength(2)
    expect(nodes.filter((node) => node.type === 'ellipse')).toHaveLength(1)
    expect(nodes.filter((node) => node.type === 'group')).toHaveLength(1)
    expect(project.rootIds).toHaveLength(2)

    const group = nodes.find((node) => node.type === 'group')
    expect(group?.children).toHaveLength(2)
    expect(group?.children.every((id) => project.nodes[id])).toBe(true)
  })

  it('a new document is white and Add stroke gives a dark stroke', () => {
    expect(createBlankProject().background).toBe('#ffffff')
    // a dark neutral, never the fill's blue (docs/spec/svg-editor.md, New documents)
    expect(DEFAULT_STROKE).toMatchObject({ paint: { kind: 'solid', color: '#171a21' }, width: 2 })
    expect(createRect().fill).not.toEqual(DEFAULT_STROKE.paint)
  })
})
