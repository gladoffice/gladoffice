// SPDX-License-Identifier: Apache-2.0
// The AI ops for rounded corners and arcs (docs/spec/svg-editor.md, Shape handles: AI parity).
import { describe, expect, it } from 'vitest'
import { createBlankProject } from '../model/factories'
import type { EllipseNode, Project, RectNode } from '../model/types'
import { applySvgOpsWith, type SvgOpsResult } from './svg-ops'

const run = (project: Project, ops: unknown[]): SvgOpsResult => applySvgOpsWith(project, ops)
function ok(result: SvgOpsResult): Project {
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  return result.project
}

describe('shape ops', () => {
  it('addEllipse and update take an arc; addRect and update take ry', () => {
    let project = ok(
      run(createBlankProject(), [
        { op: 'addRect', id: 'r', x: 0, y: 0, width: 100, height: 60, rx: 10, ry: 20 },
        { op: 'addRect', id: 's', x: 0, y: 0, width: 10, height: 10, rx: 3 },
        // an equal ry is left out, as the file leaves it out
        { op: 'addRect', id: 'eq', x: 0, y: 0, width: 10, height: 10, rx: 2, ry: 2 },
        {
          op: 'addEllipse',
          id: 'pie',
          cx: 100,
          cy: 100,
          rx: 50,
          ry: 50,
          startAngle: 0,
          endAngle: 270,
          arcType: 'slice',
        },
        { op: 'addEllipse', id: 'ring', cx: 0, cy: 0, rx: 5, ry: 5, startAngle: 0, endAngle: 90 },
        { op: 'addEllipse', id: 'whole', cx: 0, cy: 0, rx: 5, ry: 5, startAngle: 40, endAngle: 40 },
      ]),
    )
    expect(project.nodes.r).toMatchObject({ rx: 10, ry: 20 })
    expect((project.nodes.s as RectNode).ry).toBeUndefined()
    expect((project.nodes.eq as RectNode).ry).toBeUndefined()
    expect(project.nodes.pie).toMatchObject({ startAngle: 0, endAngle: 270, arcType: 'slice' })
    // the arc type defaults to a slice
    expect(project.nodes.ring).toMatchObject({ arcType: 'slice' })
    expect((project.nodes.whole as EllipseNode).startAngle).toBeUndefined()

    project = ok(
      run(project, [
        { op: 'update', id: 'r', ry: 5 },
        { op: 'update', id: 'pie', endAngle: 180, arcType: 'chord' },
        // a whole ellipse counts as 0° to 360° (360° kept as 0°)
        { op: 'update', id: 'whole', startAngle: 90 },
      ]),
    )
    expect(project.nodes.r).toMatchObject({ rx: 10, ry: 5 })
    expect(project.nodes.pie).toMatchObject({ startAngle: 0, endAngle: 180, arcType: 'chord' })
    expect(project.nodes.whole).toMatchObject({ startAngle: 90, endAngle: 0, arcType: 'slice' })
    // equal angles: whole again
    project = ok(run(project, [{ op: 'update', id: 'pie', startAngle: 180 }]))
    expect((project.nodes.pie as EllipseNode).arcType).toBeUndefined()
    // an update to equal radii leaves ry out, so a later rx moves both, as after a reload
    project = ok(run(project, [{ op: 'update', id: 'r', ry: 10 }]))
    expect((project.nodes.r as RectNode).ry).toBeUndefined()
    project = ok(run(project, [{ op: 'update', id: 'r', rx: 30 }]))
    expect(project.nodes.r).toMatchObject({ rx: 30 })
    expect((project.nodes.r as RectNode).ry).toBeUndefined()

    // refused clearly: one angle on a new ellipse, an arc type with no arc
    const one = run(createBlankProject(), [
      { op: 'addEllipse', cx: 0, cy: 0, rx: 5, ry: 5, startAngle: 10 },
    ])
    expect('failure' in one && one.failure.reason).toBeTruthy()
    const typeOnly = run(createBlankProject(), [
      { op: 'addEllipse', cx: 0, cy: 0, rx: 5, ry: 5, arcType: 'chord' },
    ])
    expect('failure' in typeOnly).toBe(true)
    const badType = run(createBlankProject(), [
      { op: 'addEllipse', cx: 0, cy: 0, rx: 5, ry: 5, startAngle: 0, endAngle: 9, arcType: 'pie' },
    ])
    expect('failure' in badType).toBe(true)
  })
})
