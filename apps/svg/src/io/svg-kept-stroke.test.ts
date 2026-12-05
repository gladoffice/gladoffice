// SPDX-License-Identifier: Apache-2.0
// A layer's own stroke parts beside its own kept stroke paint, across import, edits and
// export (docs/spec/svg-editor.md, Kept paints).
import { describe, expect, it } from 'vitest'
import { applySvgOpsWith } from '../agent/svg-ops'
import { shapeAttributes } from '../components/CanvasStage/scene'
import { strokeWithPaint, type StrokePart } from '../model/kept-paint'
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

/** A stroke edit as Properties sends it: the stroke, and the parts the user set. */
function editStroke(project: Project, id: string, change: Partial<Stroke>): Project {
  const stroke = project.nodes[id]!.stroke!
  const strokeParts = Object.keys(change).filter((key) => key !== 'paint') as StrokePart[]
  return SetNodePropsCommand([id], { stroke: { ...stroke, ...change }, strokeParts }).apply(project)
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

  it('duplicate and !important declarations are kept as written and draw as they did', () => {
    const { project } = importSvg(
      svg(
        `<path id="p" d="M0 5h9" stroke="currentColor" style="stroke-width:1 !important;stroke-width:18;stroke-linecap:round !important"/>`,
      ),
    )
    expect(exportedStroke(project, 'p')).toEqual({
      stroke: 'currentColor',
      style: 'stroke-width:1 !important;stroke-width:18;stroke-linecap:round !important',
    })
    expect(project.nodes.p!.stroke).toMatchObject({ width: 1, cap: 'round' })
    expect(shapeAttributes(project.nodes.p!)).toMatchObject({
      'stroke-width': '1',
      'stroke-linecap': 'round',
    })
    // a stylesheet's !important beats the inline declaration; the sheet is consumed on import
    const { project: sheeted } = importSvg(
      svg(
        `<style>#p { stroke-width: 1 !important }</style><path id="p" d="M0 5h9" stroke="currentColor" style="stroke-width:18"/>`,
      ),
    )
    expect(exportedStroke(sheeted, 'p')).toEqual({
      stroke: 'currentColor',
      style: 'stroke-width:18;stroke-width:1 !important',
    })
    expect(sheeted.nodes.p!.stroke!.width).toBe(1)
  })

  it('a part the edit sets is always written, even at the value Properties showed', () => {
    const square = '0 0 100 100'
    const cases: Array<[string, string, Record<string, unknown>, Record<string, string>]> = [
      [square, 'style="stroke-linecap:round !important"', { cap: 'butt' }, { style: 'butt' }],
      [square, 'style="stroke-linejoin:round !important"', { join: 'miter' }, { style: 'miter' }],
      [square, 'stroke-width="2mm"', { width: 2 }, { 'stroke-width': '2' }],
      [square, 'stroke-dasharray="10% 5%"', { dash: [10, 5] }, { 'stroke-dasharray': '10 5' }],
      // 5% of 200 × 200 is the 10 Properties shows; a resized artboard changes what it draws
      ['0 0 200 200', 'stroke-width="5%"', { width: 10 }, { 'stroke-width': '10' }],
      [square, 'stroke-width="4e-7" transform="scale(1e7)"', { width: 0 }, { 'stroke-width': '0' }],
    ]
    for (const [viewBox, parts, stroke, written] of cases) {
      // a style part is written back in the style, with its !important
      if (written.style) {
        const [part] = Object.keys(stroke)
        written.style = `stroke-line${part}:${written.style} !important`
      }
      const { project } = importSvg(
        svg(`<path id="p" d="M0 5h9" stroke="currentColor" ${parts}/>`, viewBox),
      )
      expect(exportedStroke(setStyle(project, stroke), 'p'), parts).toEqual({
        stroke: 'currentColor',
        ...written,
      })
      const key = Object.keys(stroke)[0] as keyof Stroke
      expect(exportedStroke(editStroke(project, 'p', { [key]: stroke[key] }), 'p'), parts).toEqual({
        stroke: 'currentColor',
        ...written,
      })
    }
  })

  it('an edit of a part replaces every own declaration of it with one', () => {
    const { project } = importSvg(
      svg(
        `<path id="p" d="M0 5h9" stroke="currentColor" stroke-width="24" style="stroke-width:1;stroke-dasharray:2;stroke-width:2 !important"/>`,
      ),
    )
    expect(exportedStroke(setStyle(project, { width: 4 }), 'p')).toEqual({
      stroke: 'currentColor',
      style: 'stroke-dasharray:2;stroke-width:4 !important',
    })
  })

  it('a dropped kept paint takes its own parts from the attribute and the style', () => {
    const { project } = importSvg(
      svg(
        `<path id="p" d="M0 5h9" stroke="currentColor" stroke-width="24" style="stroke-width:1"/>`,
      ),
    )
    for (const edited of [
      setStyle(project, { paint: '#ff0000' }),
      editStroke(project, 'p', { paint: { kind: 'solid', color: '#ff0000' } }),
    ]) {
      expect(edited.nodes.p!.attrs).toEqual({ id: 'p' })
      const written = exportedStroke(edited, 'p')
      expect(written.style).toBeUndefined()
      expect(written['stroke-width'] ?? '1').toBe('1')
    }
  })
})
