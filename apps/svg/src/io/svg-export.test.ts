// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  createBlankProject,
  createForeign,
  createGroup,
  createPath,
  createRect,
  createText,
} from '../model/factories'
import type { Project, SceneNode } from '../model/types'
import { importSvg } from './svg-import'
import { exportStaticSvg } from './svg-export'
import { bone, boneTrack, makeProject, rect } from '../bones/testing'
import { exportPng } from './png-export'

function shape(project: Project, id: string): unknown {
  const node = project.nodes[id]
  if (!node) return null
  const common = {
    type: node.type,
    name: node.name,
    opacity: node.opacity,
    transform: node.transform,
    fill: node.fill,
    stroke: node.stroke,
  }
  if (node.type === 'group') {
    return { ...common, children: node.children.map((childId) => shape(project, childId)) }
  }
  const geometry = { ...node } as Record<string, unknown>
  for (const key of [
    'id',
    'name',
    'visible',
    'locked',
    'opacity',
    'transform',
    'fill',
    'stroke',
    'type',
  ])
    delete geometry[key]
  return { ...common, geometry }
}

describe('exportStaticSvg', () => {
  it('round-trips hierarchy, layer names, geometry, text, paths, and paint structure', () => {
    const rect = createRect({
      id: 'card',
      name: 'Card & panel',
      width: 120,
      height: 70,
      rx: 9,
      transform: { x: 18, y: 24, rotation: 12, scaleX: 1.2, scaleY: 0.8, anchorX: 60, anchorY: 35 },
      fill: {
        kind: 'linear-gradient',
        from: { x: 0, y: 0 },
        to: { x: 120, y: 70 },
        stops: [
          { offset: 0, color: '#ff0000', opacity: 1 },
          { offset: 1, color: '#0000ff', opacity: 0.4 },
        ],
      },
      stroke: {
        paint: { kind: 'solid', color: '#112233' },
        width: 2,
        cap: 'round',
        join: 'bevel',
        dash: [6, 3],
        dashOffset: 1,
      },
    })
    const path = createPath({
      id: 'path',
      name: 'Curve',
      d: 'M0 0 Q20 30 40 0',
      transform: { anchorX: 0, anchorY: 0 },
    })
    const text = createText({
      id: 'text',
      name: 'Greeting',
      text: '<Hello & goodbye>',
      fontFamily: 'Inter',
      fontSize: 22,
      fontWeight: 600,
      textAnchor: 'middle',
      transform: { x: 80, y: 100 },
    })
    const group = createGroup({
      id: 'group',
      name: 'Foreground',
      children: [rect.id, path.id, text.id],
    })
    const nodes: Record<string, SceneNode> = {
      [group.id]: group,
      [rect.id]: rect,
      [path.id]: path,
      [text.id]: text,
    }
    const project: Project = {
      version: 1,
      id: 'project',
      name: 'Round trip',
      width: 240,
      height: 160,
      background: '#ffffff',
      fps: 30,
      duration: 3000,
      nodes,
      rootIds: [group.id],
      tracks: [],
    }

    const svg = exportStaticSvg(project, 125)
    expect(svg).toContain('<defs>')
    expect(svg).toContain('data-name="Card &amp; panel"')
    expect(svg).toContain('&lt;Hello &amp; goodbye&gt;')
    expect(svg).toContain(
      'transform="translate(78 59) rotate(12) scale(1.2 0.8) translate(-60 -35)"',
    )

    const imported = importSvg(svg)
    expect(imported.warnings).toEqual([])
    expect(imported.project.width).toBe(project.width)
    expect(imported.project.height).toBe(project.height)
    expect(imported.project.rootIds).toHaveLength(1)
    expect(shape(imported.project, imported.project.rootIds[0])).toEqual(
      shape(project, project.rootIds[0]),
    )
  })

  it('emits skewX after scale only for a skewed transform', () => {
    const plain = createRect({
      id: 'plain',
      width: 10,
      height: 10,
      transform: { anchorX: 0, anchorY: 0 },
    })
    const skewed = createRect({
      id: 'skewed',
      width: 10,
      height: 10,
      transform: { x: 4, y: 6, anchorX: 0, anchorY: 0, skewX: 26.565051 },
    })
    const project: Project = {
      version: 1,
      id: 'skew',
      name: 'Skew',
      width: 100,
      height: 100,
      background: '#ffffff',
      fps: 30,
      duration: 1000,
      nodes: { [plain.id]: plain, [skewed.id]: skewed },
      rootIds: [plain.id, skewed.id],
      tracks: [],
    }

    const svg = exportStaticSvg(project, 0)
    expect(svg).toContain('transform="translate(4 6) skewX(26.565051)"')
    expect(svg.match(/skewX/g)).toHaveLength(1)
  })

  it('writes foreign markup verbatim and wraps it only when it carries a transform', () => {
    const plain = createForeign({ id: 'plain', tag: 'use', markup: '<use href="#a" x="10"/>' })
    const placed = createForeign({
      id: 'placed',
      tag: 'use',
      markup: '<use href="#b"/>',
      opacity: 0.5,
      transform: { x: 5, y: 6, anchorX: 0, anchorY: 0 },
    })
    const project: Project = {
      version: 1,
      id: 'foreign',
      name: 'Foreign',
      width: 100,
      height: 100,
      background: '#ffffff',
      fps: 30,
      duration: 1000,
      nodes: { [plain.id]: plain, [placed.id]: placed },
      rootIds: [plain.id, placed.id],
      tracks: [],
    }

    const svg = exportStaticSvg(project, 0)
    expect(svg).toContain('<use href="#a" x="10"/>')
    expect(svg).toContain('<g transform="translate(5 6)" opacity="0.5"><use href="#b"/></g>')
  })

  it('merges preserved attributes, de-duplicates ids and keeps hidden layers', () => {
    const first = createRect({
      id: 'a',
      name: 'First',
      width: 10,
      height: 10,
      attrs: { id: 'shape', 'clip-path': 'url(#clipA)', fill: 'url(#missing)', class: 'cls-1' },
      preservedChildren: '<title>First</title>',
      fill: { kind: 'none' },
      transform: { anchorX: 0, anchorY: 0 },
    })
    const second = createRect({
      id: 'b',
      name: 'Second',
      width: 10,
      height: 10,
      visible: false,
      attrs: { id: 'shape' },
      transform: { anchorX: 0, anchorY: 0 },
    })
    const project: Project = {
      version: 1,
      id: 'preserve',
      name: 'Preserve',
      width: 100,
      height: 100,
      background: '#ffffff',
      fps: 30,
      duration: 1000,
      nodes: { [first.id]: first, [second.id]: second },
      rootIds: [first.id, second.id],
      tracks: [],
      preserved: {
        rootAttributes: {
          version: '1.1',
          'xmlns:xlink': 'http://www.w3.org/1999/xlink',
          width: '9999',
        },
        head: ['<title>Doc</title>'],
        defs: '<clipPath id="clipA"><rect width="4" height="4"/></clipPath>',
      },
    }

    const svg = exportStaticSvg(project)
    expect(svg).toContain('width="100"')
    expect(svg).not.toContain('width="9999"')
    expect(svg).toContain('version="1.1"')
    expect(svg.indexOf('<title>Doc</title>')).toBeLessThan(svg.indexOf('<defs>'))
    expect(svg).toContain('<defs><clipPath id="clipA">')
    expect(svg).toContain('class="cls-1"')
    expect(svg).toContain('fill="url(#missing)"')
    expect(svg).toContain('<rect class="cls-1" data-name="First"')
    expect(svg).toContain('<title>First</title></rect>')
    expect(svg).toContain('id="shape"')
    expect(svg).toContain('id="shape-2"')
    expect(svg).toContain('data-name="Second"')
    expect(svg).toContain('display="none"')

    const reimported = importSvg(svg)
    expect(reimported.project.nodes.shape.attrs).toMatchObject({
      'clip-path': 'url(#clipA)',
      fill: 'url(#missing)',
    })
    expect(reimported.project.nodes['shape-2'].visible).toBe(false)
  })

  it('samples animation overrides at the requested time', () => {
    const node = createRect({
      id: 'animated',
      width: 40,
      height: 20,
      transform: { x: 0, y: 5 },
      fill: { kind: 'solid', color: '#000000' },
    })
    const project: Project = {
      version: 1,
      id: 'animation',
      name: 'Animation',
      width: 100,
      height: 100,
      background: '#ffffff',
      fps: 30,
      duration: 1000,
      nodes: { [node.id]: node },
      rootIds: [node.id],
      tracks: [
        {
          id: 'x',
          nodeId: node.id,
          property: 'x',
          keyframes: [
            { id: 'x0', time: 0, value: 0, easing: { kind: 'linear' } },
            { id: 'x1', time: 1000, value: 100, easing: { kind: 'linear' } },
          ],
        },
        {
          id: 'fill',
          nodeId: node.id,
          property: 'fillColor',
          keyframes: [
            { id: 'f0', time: 0, value: '#000000', easing: { kind: 'linear' } },
            { id: 'f1', time: 1000, value: '#ffffff', easing: { kind: 'linear' } },
          ],
        },
      ],
    }

    const svg = exportStaticSvg(project, 500)
    expect(svg).toContain('x="50" y="5"')
    expect(svg).toContain('fill="#808080"')
  })
})

describe('static export of a rigged project', () => {
  it('static SVG and PNG export the pose at the playhead', async () => {
    const project = makeProject({
      bones: [bone('arm', null, 100, 100, 0, 50)],
      nodes: [rect('part', { x: 100, y: 100, anchorX: 0, anchorY: 0 }, 'arm')],
      tracks: [
        boneTrack('arm', 'rotation', [
          [0, 0],
          [1000, 90],
        ]),
      ],
    })
    expect(exportStaticSvg(project, 0)).toContain('x="100" y="100" width="40"')
    const turned = exportStaticSvg(project, 1000)
    expect(turned).toContain('transform="translate(100 100) rotate(90)"')
    expect(turned).not.toContain('data-gladoffice-bone')

    const frames: string[] = []
    await exportPng(project, { timeMs: 1000, scale: 1, background: null }, async (svg) => {
      frames.push(svg)
      return new Uint8Array([1])
    })
    // PNG frames paint their own ground (here none), not the artboard's
    const frame = (svg: string) => svg.replace(/<rect data-artboard-background[^>]*>/, '')
    expect(frames).toEqual([frame(turned)])

    // Design mode: the setup pose, whatever the bone tracks say at the playhead
    const setup = exportStaticSvg(project, 1000, { setupPose: true })
    expect(setup).toContain('x="100" y="100" width="40"')
    expect(setup).not.toContain('rotate(90)')
    await exportPng(
      project,
      { timeMs: 1000, scale: 1, background: null, setupPose: true },
      async (svg) => {
        frames.push(svg)
        return new Uint8Array([1])
      },
    )
    expect(frames).toEqual([frame(turned), frame(setup)])
  })
})

describe('radial gradients', () => {
  const stops = [
    { offset: 0, color: '#ffffff', opacity: 1 },
    { offset: 1, color: '#0000ff', opacity: 0.5 },
  ]
  const ball = (focal?: { x: number; y: number }) =>
    createRect({
      id: 'ball',
      width: 100,
      height: 80,
      transform: { x: 10, y: 20, anchorX: 0, anchorY: 0 },
      fill: {
        kind: 'radial-gradient',
        center: { x: 50, y: 40 },
        radius: 50,
        ...(focal ? { focal } : {}),
        stops,
      },
      stroke: {
        paint: { kind: 'radial-gradient', center: { x: 0, y: 0 }, radius: 4, stops },
        width: 2,
        cap: 'butt',
        join: 'miter',
        dash: [],
        dashOffset: 0,
      },
    })
  const projectWith = (node: SceneNode): Project => ({
    ...createBlankProject(),
    nodes: { [node.id]: node },
    rootIds: [node.id],
  })

  it('a radial gradient exports as radialGradient with its centre, radius and focal point', () => {
    const svg = exportStaticSvg(projectWith(ball({ x: 30, y: 25 })))
    expect(svg).toContain(
      '<radialGradient id="gradient-1" gradientUnits="userSpaceOnUse" cx="50" cy="40" r="50" fx="30" fy="25">' +
        '<stop offset="0" stop-color="#ffffff" stop-opacity="1"/>' +
        '<stop offset="1" stop-color="#0000ff" stop-opacity="0.5"/></radialGradient>',
    )
    expect(svg).toContain(
      '<radialGradient id="gradient-2" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="4">',
    )
    expect(svg).toMatch(/fill="url\(#gradient-1\)"/)
    expect(svg).toMatch(/stroke="url\(#gradient-2\)"/)
    // the gradient lives in the shape's own space, so the translation stays a transform
    expect(svg).toContain('transform="translate(10 20)"')
  })

  it('a radial gradient without a focal point writes no fx or fy', () => {
    const svg = exportStaticSvg(projectWith(ball()))
    expect(svg).toContain('cx="50" cy="40" r="50">')
    expect(svg).not.toContain('fx=')
    // a focal point on the centre writes none either
    expect(exportStaticSvg(projectWith(ball({ x: 50, y: 40 })))).not.toContain('fx=')
  })
})
