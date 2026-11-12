// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { createBlankProject } from '../model/factories'
import type { PathNode, Project } from '../model/types'
import { FLATTEN_TOLERANCE, flattenPathData } from './boolean'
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
