// SPDX-License-Identifier: Apache-2.0
// A layer's own stroke parts beside its own kept stroke paint, across import, edits and
// export (docs/spec/svg-editor.md, Kept paints).
import { describe, expect, it } from 'vitest'
import { applySvgOpsWith } from '../agent/svg-ops'
import { shapeAttributes } from '../components/CanvasStage/scene'
import { strokeWithPaint } from '../model/kept-paint'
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
  'style',
]

const PAINTS = ['url(#dots)', 'context-stroke', 'currentColor']

function svg(body: string, viewBox = '0 0 100 100'): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">
    <defs><pattern id="dots" width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1"/></pattern></defs>
    ${body}
  </svg>`
}

/** The stroke attributes (and `style`) of the exported element with `id`. */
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

function editStroke(project: Project, id: string, change: Partial<Stroke>): Project {
  const stroke = project.nodes[id]!.stroke!
  return SetNodePropsCommand([id], { stroke: { ...stroke, ...change } }).apply(project)
}

function setStyle(project: Project, stroke: unknown): Project {
  const result = applySvgOpsWith(project, [{ op: 'setStyle', ids: ['p'], stroke }])
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  return result.project
}

const ALL_PARTS = `stroke-width="5" stroke-linecap="round" stroke-linejoin="bevel" stroke-dasharray="4 2" stroke-dashoffset="1"`

describe('a kept stroke paint keeps its own stroke parts', () => {
  it('an unedited save writes them as they were', () => {
    for (const paint of PAINTS) {
      const { project } = importSvg(
        svg(`<path id="p" d="M0 0 L50 50" stroke="${paint}" ${ALL_PARTS}/>
          <rect id="r" width="20" height="20" stroke="${paint}" stroke-width="2%" stroke-dasharray="none"/>`),
      )
      expect(exportedStroke(project, 'p'), paint).toEqual({
        stroke: paint,
        'stroke-width': '5',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'bevel',
        'stroke-dasharray': '4 2',
        'stroke-dashoffset': '1',
      })
      expect(exportedStroke(project, 'r'), paint).toEqual({
        stroke: paint,
        'stroke-width': '2%',
        'stroke-dasharray': 'none',
      })
      // Properties sees a stroke with those parts
      expect(project.nodes.p!.stroke).toMatchObject({
        paint: { kind: 'none' },
        width: 5,
        cap: 'round',
        join: 'bevel',
        dash: [4, 2],
        dashOffset: 1,
      })
    }
  })

  it('an edit of other things keeps them', () => {
    const { project } = importSvg(
      svg(
        `<path id="p" d="M0 0 L50 50" stroke="url(#dots)" stroke-width="5%" stroke-linejoin="round"/>`,
      ),
    )
    const edited = SetNodePropsCommand(['p'], {
      opacity: 0.5,
      fill: { kind: 'solid', color: '#ff0000' },
      transform: { x: 3 },
    }).apply(project)
    expect(exportedStroke(edited, 'p')).toEqual({
      stroke: 'url(#dots)',
      'stroke-width': '5%',
      'stroke-linejoin': 'round',
    })
  })

  it('an edit of one part replaces it in place and keeps the others', () => {
    const { project } = importSvg(
      svg(
        `<path id="p" d="M0 0 L50 50" stroke="url(#dots)" stroke-width="5%" stroke-linecap="round" stroke-dasharray="none"/>`,
        '0 0 200 200',
      ),
    )
    // 5% of a 200 × 200 viewport is 10 units: the model knows, Properties shows it
    expect(project.nodes.p!.stroke!.width).toBe(10)
    const joined = editStroke(project, 'p', { join: 'bevel' })
    expect(exportedStroke(joined, 'p')).toEqual({
      stroke: 'url(#dots)',
      'stroke-width': '5%',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'bevel',
      'stroke-dasharray': 'none',
    })
    const wider = editStroke(joined, 'p', { width: 7 })
    expect(exportedStroke(wider, 'p')['stroke-width']).toBe('7')
    expect(exportedStroke(wider, 'p')['stroke-linecap']).toBe('round')
    // with setStyle too, even to the percentage's number
    const five = setStyle(project, { width: 5 })
    expect(exportedStroke(five, 'p')).toEqual({
      stroke: 'url(#dots)',
      'stroke-width': '5',
      'stroke-linecap': 'round',
      'stroke-dasharray': 'none',
    })
  })

  it('an inline part stays in the style, !important included, and an edit replaces it there', () => {
    const { project } = importSvg(
      svg(
        `<path id="p" d="M0 5h9" stroke="currentColor" stroke-linecap="round" style="stroke-width:12 !important;stroke-dasharray:3 1"/>`,
      ),
    )
    expect(exportedStroke(project, 'p')).toEqual({
      stroke: 'currentColor',
      'stroke-linecap': 'round',
      style: 'stroke-width:12 !important;stroke-dasharray:3 1',
    })
    // the canvas draws them as the export writes them
    expect(shapeAttributes(project.nodes.p!)).toMatchObject({
      'stroke-width': '12',
      'stroke-dasharray': '3 1',
    })
    const wider = editStroke(project, 'p', { width: 3, cap: 'square' })
    expect(exportedStroke(wider, 'p')).toEqual({
      stroke: 'currentColor',
      'stroke-linecap': 'square',
      style: 'stroke-width:3 !important;stroke-dasharray:3 1',
    })
  })

  it('a new paint, None or no stroke drops the kept paint and parts', () => {
    const { project } = importSvg(
      svg(
        `<path id="p" d="M0 0h9" stroke="currentColor" stroke-width="3" style="stroke-linecap:round"/>`,
      ),
    )
    const node = project.nodes.p!
    const solid = editStroke(project, 'p', { paint: { kind: 'solid', color: '#112233' } })
    expect(solid.nodes.p!.attrs).toEqual({ id: 'p' })
    expect(exportedStroke(solid, 'p')).toEqual({
      stroke: '#112233',
      'stroke-width': '3',
      'stroke-linecap': 'round',
    })
    // None in the stroke picker removes the stroke, as Remove stroke and setStyle "none" do
    expect(strokeWithPaint(node, node.stroke!, { kind: 'none' })).toBeNull()
    const removed = SetNodePropsCommand(['p'], { stroke: null }).apply(project)
    expect(removed.nodes.p!.attrs).toEqual({ id: 'p' })
    expect(exportedStroke(removed, 'p')).toEqual({})
    expect(exportedStroke(setStyle(project, 'none'), 'p')).toEqual({})
  })
})
