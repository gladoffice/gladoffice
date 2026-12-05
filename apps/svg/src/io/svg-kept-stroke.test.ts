// SPDX-License-Identifier: Apache-2.0
// A layer's own kept stroke paint is a normal stroke whose paint string is kept: its width,
// cap, join and dash are read, edited and written as any stroke's (docs/spec/svg-editor.md,
// Kept paints).
import { describe, expect, it } from 'vitest'
import { applySvgOpsWith } from '../agent/svg-ops'
import { shapeAttributes } from '../components/CanvasStage/scene'
import type { Project, Stroke } from '../model/types'
import { SetNodePropsCommand } from '../store/commands'
import { exportStaticSvg } from './svg-export'
import { importSvg } from './svg-import'

const PARTS = [
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-dasharray',
  'stroke-dashoffset',
]

const PAINTS = ['url(#dots)', 'context-stroke', 'currentColor']

function svg(body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
    <defs><pattern id="dots" width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1"/></pattern></defs>
    ${body}
  </svg>`
}

/** The stroke attributes of the exported element with `id`. */
function exportedStroke(project: Project, id: string): Record<string, string> {
  const markup = exportStaticSvg(project)
  const element = new DOMParser().parseFromString(markup, 'image/svg+xml').getElementById(id)
  if (!element) throw new Error(`no #${id} in the export`)
  return Object.fromEntries(
    PARTS.filter((name) => element.hasAttribute(name)).map((name) => [
      name,
      element.getAttribute(name)!,
    ]),
  )
}

/** A stroke edit as Properties sends it: the layer's stroke with one change. */
function editStroke(project: Project, change: Partial<Stroke>): Project {
  const stroke = project.nodes.p!.stroke!
  return SetNodePropsCommand(['p'], { stroke: { ...stroke, ...change } }).apply(project)
}

function setStyle(project: Project, stroke: unknown): Project {
  const result = applySvgOpsWith(project, [{ op: 'setStyle', ids: ['p'], stroke }])
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  return result.project
}

const SHAPE = `<path id="p" d="M0 0 L50 50" stroke-width="5" stroke-linecap="round" stroke-dasharray="4 2" style="stroke-linejoin:bevel;stroke-dashoffset:1"`

describe('a kept stroke paint is a normal stroke whose paint is kept', () => {
  it('an unedited save writes the stroke parts as for a black stroke', () => {
    const black = exportedStroke(importSvg(svg(`${SHAPE} stroke="black"/>`)).project, 'p')
    expect(black).toMatchObject({ 'stroke-width': '5', 'stroke-linejoin': 'bevel' })
    for (const paint of PAINTS) {
      const { project } = importSvg(svg(`${SHAPE} stroke="${paint}"/>`))
      expect(exportedStroke(project, 'p'), paint).toEqual({ ...black, stroke: paint })
      // Properties sees the stroke, paint none
      expect(project.nodes.p!.stroke, paint).toEqual({
        ...importSvg(svg(`${SHAPE} stroke="black"/>`)).project.nodes.p!.stroke,
        paint: { kind: 'none' },
      })
      // the canvas draws the kept paint with those parts
      expect(shapeAttributes(project.nodes.p!), paint).toMatchObject({
        stroke: paint,
        'stroke-width': 5,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'bevel',
        'stroke-dasharray': '4 2',
        'stroke-dashoffset': 1,
      })
    }
  })

  it('an edit of other things keeps the kept paint and the parts', () => {
    const { project } = importSvg(svg(`${SHAPE} stroke="url(#dots)"/>`))
    const before = exportedStroke(project, 'p')
    const edited = SetNodePropsCommand(['p'], {
      opacity: 0.5,
      fill: { kind: 'solid', color: '#ff0000' },
      transform: { x: 3 },
    }).apply(project)
    expect(exportedStroke(edited, 'p')).toEqual(before)
  })

  it('an edit of one part keeps the kept paint and the other parts', () => {
    const { project } = importSvg(svg(`${SHAPE} stroke="context-stroke"/>`))
    const before = exportedStroke(project, 'p')
    expect(exportedStroke(editStroke(project, { width: 7 }), 'p')).toEqual({
      ...before,
      'stroke-width': '7',
    })
    expect(exportedStroke(setStyle(project, { cap: 'square' }), 'p')).toEqual({
      ...before,
      'stroke-linecap': 'square',
    })
  })

  it('a new paint, None or no stroke drops the kept paint as for any stroke', () => {
    const { project } = importSvg(svg(`${SHAPE} stroke="currentColor"/>`))
    const solid = editStroke(project, { paint: { kind: 'solid', color: '#112233' } })
    expect(solid.nodes.p!.attrs?.stroke).toBeUndefined()
    expect(exportedStroke(solid, 'p')).toMatchObject({ stroke: '#112233', 'stroke-width': '5' })
    expect(exportedStroke(setStyle(project, { paint: '#112233' }), 'p').stroke).toBe('#112233')
    // None in the stroke picker: the stroke stays, with no paint
    const none = editStroke(project, { paint: { kind: 'none' } })
    expect(none.nodes.p!.attrs?.stroke).toBeUndefined()
    expect(exportedStroke(none, 'p').stroke ?? 'none').toBe('none')
    for (const removed of [
      SetNodePropsCommand(['p'], { stroke: null }).apply(project),
      setStyle(project, 'none'),
    ]) {
      expect(removed.nodes.p!.attrs?.stroke).toBeUndefined()
      expect(exportedStroke(removed, 'p')).toEqual({})
    }
  })
})
