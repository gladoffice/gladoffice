// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { isCombinable } from '../model/boolean'
import {
  createBlankProject,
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
import type { PathNode, Project } from '../model/types'
import { booleanShapeIds } from '../store/boolean-actions'
import { FLATTEN_TOLERANCE, flattenPathData } from '../engine/region'
import { newShapeNode } from '../shapes/shape-path'
import { importSvg } from '../io/svg-import'
import { booleanRefusal } from './boolean'
import { applySvgOps, applySvgOpsWith } from './svg-ops'

const IDENTITY = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }

async function apply(project: Project, ops: unknown[]): Promise<Project> {
  const result = await applySvgOps(project, ops)
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  return result.project
}

/** Every vertex of the path and the middle of every edge, as artboard points. */
function samples(node: PathNode): { x: number; y: number }[] {
  const rings = flattenPathData(node.d, IDENTITY)!
  return rings.flatMap((ring) =>
    ring.flatMap((p, i) => {
      const q = ring[(i + 1) % ring.length]!
      return [p, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }]
    }),
  )
}

describe('boolean ops', () => {
  it('the menu and the AI op combine the same layer types', () => {
    const nodes = [
      createRect(),
      createEllipse(),
      createPolygon(),
      createPath(),
      createLine(),
      createGroup(),
      createText(),
      createImage(),
      createForeign({ tag: 'foreignObject' }),
    ]
    const project: Project = {
      ...createBlankProject(),
      nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
      rootIds: nodes.map((node) => node.id),
    }
    const menu = booleanShapeIds(project, project.rootIds)
    expect(menu.map((id) => project.nodes[id]!.type)).toEqual([
      'rect',
      'ellipse',
      'polygon',
      'path',
    ])
    for (const node of nodes) {
      expect(booleanRefusal(node) === null, node.type).toBe(isCombinable(node))
      expect(menu.includes(node.id), node.type).toBe(isCombinable(node))
    }
  })

  it('a boolean union of two overlapping circles is one path', async () => {
    const base = createBlankProject()
    const project = await apply(base, [
      { op: 'addRect', id: 'under', x: 0, y: 0, width: 10, height: 10 },
      { op: 'addEllipse', id: 'a', cx: 100, cy: 100, rx: 50, ry: 50, fill: '#ff0000' },
      { op: 'addEllipse', id: 'b', cx: 160, cy: 100, rx: 50, ry: 50, fill: '#0000ff' },
      { op: 'addRect', id: 'over', x: 0, y: 0, width: 10, height: 10 },
      { op: 'boolean', ids: ['a', 'b'], mode: 'union', id: 'blob' },
    ])
    // one path in the first circle's place; the circles are gone
    expect(project.rootIds).toEqual(['under', 'blob', 'over'])
    expect(project.nodes.a).toBeUndefined()
    expect(project.nodes.b).toBeUndefined()
    const blob = project.nodes.blob as PathNode
    expect(blob).toMatchObject({ type: 'path', fill: { kind: 'solid', color: '#ff0000' } })
    expect(blob.attrs?.['fill-rule']).toBeUndefined()
    expect(blob.d.match(/M/g)).toHaveLength(1)
    // every point of the outline lies on one of the circles, within the tolerance
    for (const p of samples(blob)) {
      const off = Math.min(
        Math.abs(Math.hypot(p.x - 100, p.y - 100) - 50),
        Math.abs(Math.hypot(p.x - 160, p.y - 100) - 50),
      )
      expect(off).toBeLessThanOrEqual(FLATTEN_TOLERANCE + 0.05)
      // and outside neither circle's inside: no point is deep inside the union
      expect(
        Math.min(Math.hypot(p.x - 100, p.y - 100), Math.hypot(p.x - 160, p.y - 100)),
      ).toBeGreaterThan(49.8)
    }
  })

  it("a boolean result keeps the bottom layer's effects, as Convert to Path does", async () => {
    const star = {
      ...newShapeNode('star-5', { x: 0, y: 0, width: 100, height: 100 }, { id: 'star' }),
      blur: 2,
      shadow: { x: 3, y: 4, blur: 5, color: '#000000', opacity: 0.5 },
      blend: 'multiply' as const,
      markerEnd: 'arrow' as const,
      attrs: { 'fill-opacity': '0.5', 'fill-rule': 'evenodd', pathLength: '10', id: 'Star 1' },
    }
    const box = createRect({
      id: 'box',
      width: 60,
      height: 60,
      transform: { x: 50, y: 50 } as never,
    })
    const project = await apply(
      { ...createBlankProject(), nodes: { star, box }, rootIds: ['star', 'box'] },
      [{ op: 'boolean', ids: ['star', 'box'], mode: 'union', id: 'joined' }],
    )
    expect(project.nodes.joined).toMatchObject({
      type: 'path',
      blur: 2,
      shadow: star.shadow,
      blend: 'multiply',
      markerEnd: 'arrow',
    })
    // its look stays; what described the old outline (or named the old layer) goes
    expect(project.nodes.joined!.attrs).toEqual({ 'fill-opacity': '0.5' })
  })

  it("a boolean result paints as the bottom layer's model fill and stroke", async () => {
    const stroke = {
      paint: { kind: 'solid', color: '#00ff00' },
      width: 8,
      cap: 'round',
      join: 'bevel',
      dash: [4, 2],
      dashOffset: 1,
    } as const
    // a kept fill attribute under a model fill is not what the layer shows: the model is
    const bottom = createPath({
      id: 'bottom',
      d: 'M0 0H10V10H0Z',
      fill: { kind: 'solid', color: '#0000ff' },
      stroke: { ...stroke, dash: [...stroke.dash] },
      attrs: { fill: 'currentColor', color: 'red' },
    })
    const top = createPath({ id: 'top', d: 'M5 0H15V10H5Z' })
    const project = await apply(
      { ...createBlankProject(), nodes: { bottom, top }, rootIds: ['bottom', 'top'] },
      [{ op: 'boolean', ids: ['bottom', 'top'], mode: 'union', id: 'joined' }],
    )
    const joined = project.nodes.joined!
    expect(joined.fill).toEqual({ kind: 'solid', color: '#0000ff' })
    expect(joined.stroke).toEqual(stroke)
  })

  it("a boolean is refused when the bottom layer's paint is kept from the file", async () => {
    const top = createPath({ id: 'top', d: 'M5 0H15V10H5Z' })
    // a fill, an inherited colour and a stroke the model does not hold (Codex r6, 1 to 3)
    for (const attrs of <Record<string, string>[]>[
      { fill: 'currentColor', color: 'red' },
      { fill: 'currentColor', color: 'inherit' },
      { stroke: 'currentColor', color: 'red' },
    ]) {
      const bottom = createPath({
        id: 'bottom',
        d: 'M0 0H10V10H0Z',
        fill: { kind: 'none' },
        stroke: null,
        attrs,
      })
      const result = await applySvgOps(
        { ...createBlankProject(), nodes: { bottom, top }, rootIds: ['bottom', 'top'] },
        [{ op: 'boolean', ids: ['bottom', 'top'], mode: 'union', id: 'joined' }],
      )
      expect(result).toMatchObject({
        failure: { error: expect.stringContaining('is kept from the file as written') },
      })
    }
  })

  it('a boolean on a layer inheriting a kept paint is refused as for its own', async () => {
    const { project } = importSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><g color="red" stroke="currentColor">' +
        '<path id="bottom" d="M0 0H10V10H0Z"/><path id="top" d="M5 0H15V10H5Z"/></g></svg>',
    )
    const result = await applySvgOps(project, [
      { op: 'boolean', ids: ['bottom', 'top'], mode: 'union', id: 'joined' },
    ])
    expect(result).toMatchObject({
      failure: { error: expect.stringContaining('is kept from the file as written') },
    })
  })

  it('the kept-paint refusal comes before the outlines are read', async () => {
    const bottom = createPath({
      id: 'bottom',
      d: 'M0 0H10V10H0Z',
      fill: { kind: 'none' },
      attrs: { fill: 'currentColor' },
    })
    // compact arc flags the outline reader does not take (Codex r7)
    const top = createPath({ id: 'top', d: 'M0 10A10 10 0 0110 0H0Z' })
    const result = await applySvgOps(
      { ...createBlankProject(), nodes: { bottom, top }, rootIds: ['bottom', 'top'] },
      [{ op: 'boolean', ids: ['bottom', 'top'], mode: 'union', id: 'joined' }],
    )
    expect(result).toMatchObject({
      failure: { error: expect.stringContaining('is kept from the file as written') },
    })
  })

  it("a boolean result drops the bottom layer's kept animations", async () => {
    const bottom = createPath({
      id: 'bottom',
      d: 'M0 0H10V10H0Z',
      transform: { x: 100, y: 0 } as never,
      preservedChildren: '<set attributeName="clip-path" to="url(#local)" begin="0s"/>',
    })
    const top = createPath({ id: 'top', d: 'M105 0H115V10H105Z' })
    const project = await apply(
      { ...createBlankProject(), nodes: { bottom, top }, rootIds: ['bottom', 'top'] },
      [{ op: 'boolean', ids: ['bottom', 'top'], mode: 'union', id: 'joined' }],
    )
    expect(project.nodes.joined).not.toHaveProperty('preservedChildren')
  })

  it("a boolean result drops the bottom layer's clip, mask and filter", async () => {
    // a clip in the bottom layer's own coordinates would hide the moved result
    const bottom = createPath({
      id: 'bottom',
      d: 'M0 0H10V10H0Z',
      transform: { x: 100, y: 0 } as never,
      attrs: {
        'clip-path': 'url(#local)',
        mask: 'url(#m)',
        filter: 'url(#f)',
        style: 'clip-path:url(#local)',
        class: 'clipped',
        transform: 'translate(5 0)',
        'fill-opacity': '0.5',
        'stroke-opacity': '0.25',
        'stroke-linejoin': 'round',
        'mix-blend-mode': 'screen',
      },
    })
    const top = createPath({ id: 'top', d: 'M105 0H115V10H105Z' })
    const project = await apply(
      { ...createBlankProject(), nodes: { bottom, top }, rootIds: ['bottom', 'top'] },
      [{ op: 'boolean', ids: ['bottom', 'top'], mode: 'union', id: 'joined' }],
    )
    expect(project.nodes.joined!.attrs).toEqual({
      'fill-opacity': '0.5',
      'stroke-opacity': '0.25',
      'stroke-linejoin': 'round',
      'mix-blend-mode': 'screen',
    })
  })

  it('subtract keeps the hole, and shapes in a moved group are combined where they show', async () => {
    const project = await apply(createBlankProject(), [
      { op: 'addGroup', id: 'g', x: 200, y: 0 },
      { op: 'addRect', id: 'square', parent: 'g', x: 0, y: 0, width: 100, height: 100 },
      { op: 'addEllipse', id: 'hole', cx: 250, cy: 50, rx: 20, ry: 20 },
      { op: 'boolean', ids: ['square', 'hole'], mode: 'subtract', id: 'frame' },
    ])
    const frame = project.nodes.frame as PathNode
    expect(project.nodes.g).toMatchObject({ children: ['frame'] })
    expect(frame.attrs).toEqual({ 'fill-rule': 'evenodd' })
    expect(frame.d.match(/M/g)).toHaveLength(2)
    // the path is in the group's space: the hole at artboard x 250 is at 50 there
    const rings = flattenPathData(frame.d, IDENTITY)!
    const inner = rings.find((ring) => ring.every((p) => p.x > 20 && p.x < 80))!
    expect(inner).toBeDefined()
    for (const p of inner) expect(Math.abs(Math.hypot(p.x - 50, p.y - 50) - 20)).toBeLessThan(0.15)
  })

  it('a boolean result keeps a radial gradient in place', async () => {
    const stops = [
      { offset: 0, color: '#ffffff' },
      { offset: 1, color: '#000000' },
    ]
    const project = await apply(createBlankProject(), [
      { op: 'addEllipse', id: 'a', cx: 100, cy: 100, rx: 25, ry: 25 },
      { op: 'transform', ids: ['a'], scaleX: 2, scaleY: 2 },
      {
        op: 'setStyle',
        ids: ['a'],
        fill: { type: 'radial', center: { x: 0, y: 0 }, radius: 10, focal: { x: 5, y: 0 }, stops },
      },
      { op: 'addEllipse', id: 'b', cx: 160, cy: 100, rx: 50, ry: 50 },
      { op: 'boolean', ids: ['a', 'b'], mode: 'union', id: 'blob' },
    ])
    expect(project.nodes.blob!.fill).toMatchObject({
      kind: 'radial-gradient',
      center: { x: 100, y: 100 },
      radius: 20,
      focal: { x: 110, y: 100 },
    })
  })

  it('intersect of shapes that do not meet is refused, and nothing changes', async () => {
    const project = await apply(createBlankProject(), [
      { op: 'addRect', id: 'a', x: 0, y: 0, width: 10, height: 10 },
      { op: 'addRect', id: 'b', x: 50, y: 50, width: 10, height: 10 },
    ])
    const result = await applySvgOps(project, [
      { op: 'boolean', ids: ['a', 'b'], mode: 'intersect' },
    ])
    expect(result).toEqual({
      failure: expect.objectContaining({
        index: 0,
        error: 'the intersect of these shapes is empty',
      }),
    })
    // the synchronous runner without a clipper says so instead of guessing
    expect(applySvgOpsWith(project, [{ op: 'boolean', ids: ['a', 'b'], mode: 'union' }])).toEqual({
      failure: expect.objectContaining({ error: expect.stringContaining('async') }),
    })
  })
})
