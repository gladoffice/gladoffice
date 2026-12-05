// SPDX-License-Identifier: Apache-2.0
// Kept paints and their stroke parts across import, edits and export
// (docs/spec/svg-editor.md, Kept paints).
import { describe, expect, it } from 'vitest'
import { applySvgOpsWith } from '../agent/svg-ops'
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

function svg(body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
    <defs><pattern id="dots" width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1"/></pattern></defs>
    ${body}
  </svg>`
}

/** The stroke attributes of the exported element with `id`; absent ones left out. */
function exportedStroke(project: Project, id: string, attributes = PARTS): Record<string, string> {
  const document = new DOMParser().parseFromString(exportStaticSvg(project), 'image/svg+xml')
  const element = document.getElementById(id)
  if (!element) throw new Error(`no #${id} in the export`)
  return Object.fromEntries(
    attributes
      .filter((name) => element.hasAttribute(name))
      .map((name) => [name, element.getAttribute(name)!]),
  )
}

function editStroke(project: Project, id: string, change: Partial<Stroke>): Project {
  const stroke = project.nodes[id]!.stroke!
  return SetNodePropsCommand([id], { stroke: { ...stroke, ...change } }).apply(project)
}

const PAINTS = ['url(#dots)', 'context-stroke']

describe('kept stroke paints', () => {
  for (const paint of PAINTS) {
    it(`a kept stroke keeps its own width, cap, join and dash on an unedited round-trip (${paint})`, () => {
      const { project } = importSvg(
        svg(
          `<path id="p" d="M0 0 L50 50" stroke="${paint}" stroke-width="5" stroke-linecap="round" stroke-linejoin="bevel" stroke-dasharray="4 2" stroke-dashoffset="1"/>`,
        ),
      )
      expect(exportedStroke(project, 'p')).toEqual({
        stroke: paint,
        'stroke-width': '5',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'bevel',
        'stroke-dasharray': '4 2',
        'stroke-dashoffset': '1',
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
    })

    it(`a kept stroke keeps a percentage width and dasharray none (${paint})`, () => {
      const { project } = importSvg(
        svg(
          `<g stroke-dasharray="3 3"><rect id="r" width="20" height="20" style="stroke:${paint};stroke-width:2%;stroke-dasharray:none"/></g>`,
        ),
      )
      expect(exportedStroke(project, 'r')).toEqual({
        stroke: paint,
        'stroke-width': '2%',
        'stroke-dasharray': 'none',
      })
    })

    it(`a kept stroke keeps its other parts after one part is edited (${paint})`, () => {
      const { project } = importSvg(
        svg(
          `<path id="p" d="M0 0 L50 50" stroke="${paint}" stroke-width="5%" stroke-linecap="round" stroke-linejoin="bevel" stroke-dasharray="none"/>`,
        ),
      )
      const capped = editStroke(project, 'p', { cap: 'square' })
      expect(exportedStroke(capped, 'p')).toEqual({
        stroke: paint,
        'stroke-width': '5%',
        'stroke-linecap': 'square',
        'stroke-linejoin': 'bevel',
        'stroke-dasharray': 'none',
      })
      const widened = editStroke(capped, 'p', { width: 7 })
      expect(exportedStroke(widened, 'p')).toEqual({
        stroke: paint,
        'stroke-width': '7',
        'stroke-linecap': 'square',
        'stroke-linejoin': 'bevel',
        'stroke-dasharray': 'none',
      })
      const dashed = editStroke(widened, 'p', { dash: [] })
      expect(exportedStroke(dashed, 'p')['stroke-dasharray']).toBe('none')
      expect(editStroke(widened, 'p', { dash: [6, 1] }).nodes.p!.attrs!['stroke-dasharray']).toBe(
        '6 1',
      )
    })

    it(`a kept stroke keeps its parts after an unrelated edit (${paint})`, () => {
      const { project } = importSvg(
        svg(
          `<path id="p" d="M0 0 L50 50" stroke="${paint}" stroke-width="5" stroke-linejoin="round"/>`,
        ),
      )
      const edited = SetNodePropsCommand(['p'], {
        opacity: 0.5,
        fill: { kind: 'solid', color: '#ff0000' },
      }).apply(project)
      expect(exportedStroke(edited, 'p')).toEqual({
        stroke: paint,
        'stroke-width': '5',
        'stroke-linejoin': 'round',
      })
    })
  }

  it('a new stroke paint drops the kept paint and parts', () => {
    const { project } = importSvg(
      svg(
        `<path id="p" d="M0 0 L50 50" stroke="url(#dots)" stroke-width="5%" stroke-linecap="round" stroke-dasharray="none"/>`,
      ),
    )
    const solid = editStroke(project, 'p', { paint: { kind: 'solid', color: '#112233' } })
    expect(solid.nodes.p!.attrs).toEqual({ id: 'p' })
    expect(exportedStroke(solid, 'p')).toEqual({
      stroke: '#112233',
      'stroke-width': '5',
      'stroke-linecap': 'round',
    })
    const removed = SetNodePropsCommand(['p'], { stroke: null }).apply(project)
    expect(removed.nodes.p!.attrs).toEqual({ id: 'p' })
    expect(exportedStroke(removed, 'p')).toEqual({})
  })

  it('a child inheriting a kept stroke gets no stroke="none"', () => {
    for (const paint of PAINTS) {
      const { project } = importSvg(
        svg(
          `<g id="g" stroke="${paint}" stroke-width="3"><path id="a" d="M0 0 L9 9"/><path id="b" d="M0 0 L9 9" stroke-linecap="round"/></g>`,
        ),
      )
      expect(exportedStroke(project, 'g')).toEqual({ stroke: paint, 'stroke-width': '3' })
      expect(exportedStroke(project, 'a')).toEqual({})
      expect(exportedStroke(project, 'b')).toEqual({ 'stroke-linecap': 'round' })
      // still unchanged after an unrelated edit
      const moved = SetNodePropsCommand(['a'], { opacity: 0.5 }).apply(project)
      expect(exportedStroke(moved, 'a')).toEqual({})
    }
  })

  it('a child inheriting a kept fill gets no fill="none"', () => {
    const { project } = importSvg(
      svg(`<g fill="url(#dots)"><rect id="r" width="9" height="9"/></g>`),
    )
    expect(exportedStroke(project, 'r', ['fill'])).toEqual({})
    const filled = SetNodePropsCommand(['r'], {
      fill: { kind: 'solid', color: '#00ff00' },
    }).apply(project)
    expect(exportedStroke(filled, 'r', ['fill'])).toEqual({ fill: '#00ff00' })
  })

  it('a modelled stroke under a dashed group writes dasharray none', () => {
    const { project } = importSvg(
      svg(
        `<g stroke="#000000" stroke-dasharray="3 3"><path id="p" d="M0 0 L9 9" stroke-dasharray="none"/></g>`,
      ),
    )
    expect(exportedStroke(project, 'p')['stroke-dasharray']).toBe('none')
  })

  it('setStyle stroke width keeps a kept stroke paint', () => {
    const { project } = importSvg(
      svg(
        `<path id="p" d="M0 0 L50 50" stroke="url(#dots)" stroke-width="5%" stroke-linecap="round"/>`,
      ),
    )
    const result = applySvgOpsWith(project, [{ op: 'setStyle', ids: ['p'], stroke: { width: 2 } }])
    if ('failure' in result) throw new Error(JSON.stringify(result.failure))
    expect(exportedStroke(result.project, 'p')).toEqual({
      stroke: 'url(#dots)',
      'stroke-width': '2',
      'stroke-linecap': 'round',
    })
  })
})
