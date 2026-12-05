// SPDX-License-Identifier: Apache-2.0
// The agent's gallery shapes: addShape, update and the guide's shape names
// (docs/spec/svg-editor.md, AI and Basic shapes).
import { readGuide } from '@gladoffice/platform/op-catalog'
import { describe, expect, it } from 'vitest'
import { createBlankProject } from '../model/factories'
import type { Project, ShapeNode } from '../model/types'
import * as kit from '../shapes/shape-path'
import { SHAPE_ID_NOTE, shapeOutline } from '../shapes/shape-path'
import { describeSvgObject } from './describe'
import { applySvgOpsWith, svgGuide, type SvgOpsResult } from './svg-ops'

function ok(result: SvgOpsResult): Project {
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  return result.project
}
const run = (project: Project, ops: unknown[]) => ok(applySvgOpsWith(project, ops, undefined, kit))

describe('svg shape ops', () => {
  it('addShape adds a parametric shape', () => {
    const project = run(createBlankProject(), [
      { op: 'addShape', id: 'star', shapeId: 'star', x: 100, y: 80, width: 200, height: 150 },
      {
        op: 'addShape',
        id: 'flow',
        shapeId: 'flowChartDecision',
        x: 0,
        y: 0,
        width: 80,
        height: 60,
        fill: '#ff0000',
      },
    ])
    const star = project.nodes.star as ShapeNode
    // an everyday name means the gallery's shape
    expect(star).toMatchObject({ type: 'shape', shapeId: 'star-5', width: 200, height: 150 })
    expect(star.transform).toMatchObject({ x: 100, y: 80, anchorX: 100, anchorY: 75 })
    expect(star.d).toBe(shapeOutline('star-5', 200, 150).d)
    // an OOXML preset name too, with the style fields every add op takes
    expect(project.nodes.flow).toMatchObject({
      type: 'shape',
      shapeId: 'prst:flowChartDecision',
      fill: { kind: 'solid', color: '#ff0000' },
    })
    // svg_read gives its parameters, not its outline
    const outline = JSON.stringify(describeSvgObject(project))
    expect(outline).toContain('"shapeId":"star-5"')
    expect(outline).not.toContain(star.d)
  })

  it('addShape refuses a name that is no shape and lists the names', () => {
    const result = applySvgOpsWith(
      createBlankProject(),
      [{ op: 'addShape', shapeId: 'dodecahedron', x: 0, y: 0, width: 10, height: 10 }],
      undefined,
      kit,
    )
    expect('failure' in result && result.failure.error).toMatch(
      /unknown shape "dodecahedron".*star-5/,
    )
  })

  it('a shape size beyond MAX_SHAPE_SIZE is refused', () => {
    const failure = (project: Project, op: Record<string, unknown>) => {
      const result = applySvgOpsWith(project, [op], undefined, kit)
      return 'failure' in result ? result.failure.error : null
    }
    const big = { op: 'addShape', id: 'a', shapeId: 'rect', x: 0, y: 0, width: 1e160, height: 10 }
    expect(failure(createBlankProject(), big)).toMatch(/width.*10000000/)
    const added = run(createBlankProject(), [{ ...big, width: 100 }])
    expect(failure(added, { op: 'update', id: 'a', height: 1e8 })).toMatch(/height.*10000000/)
  })

  it("update changes a shape's size and adjustments", () => {
    const added = run(createBlankProject(), [
      { op: 'addShape', id: 'a', shapeId: 'arrow-right', x: 10, y: 10, width: 100, height: 50 },
    ])
    const project = run(added, [
      { op: 'update', id: 'a', width: 300, adjust: { adj1: 30000, adj2: 60000 } },
    ])
    const arrow = project.nodes.a as ShapeNode
    expect(arrow).toMatchObject({ width: 300, height: 50, adjust: { adj1: 30000, adj2: 60000 } })
    expect(arrow.d).toBe(shapeOutline('arrow-right', 300, 50, arrow.adjust).d)
    // its top left corner stays
    expect(arrow.transform).toMatchObject({ x: 10, y: 10 })
    // another shape: its adjustments go with the old one
    const heart = run(project, [{ op: 'update', id: 'a', shapeId: 'heart' }]).nodes.a as ShapeNode
    expect(heart).toMatchObject({ shapeId: 'heart', width: 300 })
    expect(heart.adjust).toBeUndefined()
    // another shape with its own adjustments keeps them
    const rounded = run(project, [
      { op: 'update', id: 'a', shapeId: 'rounded-rect', adjust: { adj: 50000 } },
    ]).nodes.a as ShapeNode
    expect(rounded).toMatchObject({ shapeId: 'rounded-rect', adjust: { adj: 50000 } })
    // toPath makes it a plain path with the same outline
    const path = run(project, [{ op: 'toPath', ids: ['a'] }]).nodes.a!
    expect(path).toMatchObject({ type: 'path', d: arrow.d })
  })

  it('the shapes guide lists the shape names', () => {
    const text = readGuide(svgGuide(SHAPE_ID_NOTE), { topic: 'shapes' }).output
    expect(text).toContain('addShape')
    expect(text).toMatch(/shapeId takes [^;]*star-5/)
  })
})
