// SPDX-License-Identifier: Apache-2.0
// Kept paints and their stroke parts across import, edits and export
// (docs/spec/svg-editor.md, Kept paints).
import { describe, expect, it } from 'vitest'
import { applySvgOps, applySvgOpsWith } from '../agent/svg-ops'
import { shapeAttributes } from '../components/CanvasStage/scene'
import { displayProjectAt } from '../engine/apply'
import { rootPaintAttributes, strokeWithPaint } from '../model/kept-paint'
import type { Project, Stroke } from '../model/types'
import { SetNodePropsCommand } from '../store/commands'
import { GroupCommand, ReorderCommand } from '../store/structure-commands'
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

function svg(body: string, root = 'viewBox="0 0 100 100"'): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" ${root}>
    <defs><pattern id="dots" width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1"/></pattern></defs>
    ${body}
  </svg>`
}

/** The exported element with `id` (at `timeMs` when given). */
function exported(project: Project, id: string, timeMs?: number): Element {
  const markup = exportStaticSvg(project, timeMs)
  const element = new DOMParser().parseFromString(markup, 'image/svg+xml').getElementById(id)
  if (!element) throw new Error(`no #${id} in the export`)
  return element
}

/** The stroke attributes of the exported element with `id`; absent ones left out. */
function exportedStroke(project: Project, id: string, attributes = PARTS): Record<string, string> {
  const element = exported(project, id)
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
          `<g stroke-dasharray="3 3"><rect id="r" width="20" height="20" stroke="${paint}" stroke-width="2%" stroke-dasharray="none"/></g>`,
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

  it('a new stroke paint drops the kept paint and keeps the parts as written', () => {
    const { project } = importSvg(
      svg(
        `<path id="p" d="M0 0 L50 50" stroke="url(#dots)" stroke-width="5%" stroke-linecap="round" stroke-dasharray="none"/>`,
        'viewBox="0 0 200 200"',
      ),
    )
    // 5% of a 200 × 200 viewport is 10 units: the model knows, Properties shows it
    expect(project.nodes.p!.stroke!.width).toBe(10)
    const solid = editStroke(project, 'p', { paint: { kind: 'solid', color: '#112233' } })
    expect(solid.nodes.p!.attrs!.stroke).toBeUndefined()
    expect(exportedStroke(solid, 'p')).toEqual({
      stroke: '#112233',
      'stroke-width': '5%',
      'stroke-linecap': 'round',
      'stroke-dasharray': 'none',
    })
    // a width edit writes the new value, even one equal to the percentage's number
    const result = applySvgOpsWith(project, [{ op: 'setStyle', ids: ['p'], stroke: { width: 5 } }])
    if ('failure' in result) throw new Error(JSON.stringify(result.failure))
    expect(exportedStroke(result.project, 'p')['stroke-width']).toBe('5')
    const removed = SetNodePropsCommand(['p'], { stroke: null }).apply(project)
    expect(removed.nodes.p!.attrs).toEqual({ id: 'p' })
    expect(exportedStroke(removed, 'p')).toEqual({})
  })

  it('a paint edit writes no inherited width onto the child', () => {
    const { project } = importSvg(
      svg(`<g id="g" stroke="currentColor" stroke-width="2"><path id="c" d="M0 0h9"/></g>`),
    )
    const wider = editStroke(project, 'g', { width: 8 })
    expect(exportedStroke(wider, 'g')['stroke-width']).toBe('8')
    const recoloured = editStroke(wider, 'c', { paint: { kind: 'solid', color: '#ff0000' } })
    expect(exportedStroke(recoloured, 'c')).toEqual({ stroke: '#ff0000' })
  })

  it('choosing None for a kept stroke removes it', () => {
    const { project } = importSvg(svg(`<path id="p" d="M0 0h9" stroke="currentColor"/>`))
    const node = project.nodes.p!
    expect(strokeWithPaint(node, node.stroke!, { kind: 'none' })).toBeNull()
    expect(strokeWithPaint(node, node.stroke!, { kind: 'solid', color: '#ff0000' })).toMatchObject({
      paint: { kind: 'solid', color: '#ff0000' },
    })
    // the agent's way: setStyle stroke "none"
    const result = applySvgOpsWith(project, [{ op: 'setStyle', ids: ['p'], stroke: 'none' }])
    if ('failure' in result) throw new Error(JSON.stringify(result.failure))
    expect(exportedStroke(result.project, 'p')).toEqual({})
  })

  it('inline kept declarations stay in the style attribute as written', () => {
    const { project } = importSvg(
      svg(`<style>g > path { stroke: blue }</style>
        <g color="red" stroke="currentColor"><path id="p" d="M0 0h9" style="stroke:inherit"/></g>
        <path id="q" d="M0 5h9" stroke="currentColor" style="stroke-width:12 !important"/>`),
    )
    const p = exported(project, 'p')
    expect(p.getAttribute('style')).toContain('stroke:inherit')
    expect(p.hasAttribute('stroke')).toBe(false)
    const q = exported(project, 'q')
    expect(q.getAttribute('style')).toContain('stroke-width:12 !important')
    expect(q.hasAttribute('stroke-width')).toBe(false)
    expect(q.getAttribute('stroke')).toBe('currentColor')
    // an edit replaces the declaration, so it keeps its precedence
    const wider = editStroke(project, 'q', { width: 3 })
    expect(exported(wider, 'q').getAttribute('style')).toContain('stroke-width:3')
    expect(exported(wider, 'q').getAttribute('style')).not.toContain('12')
  })

  it('a layer with an inherited kept paint keeps its transform', () => {
    const { project } = importSvg(
      svg(`<g stroke="url(#dots)"><line id="l" x2="80" transform="translate(5 10)"/></g>`),
    )
    const line = exported(project, 'l')
    expect(line.getAttribute('transform')).toMatch(/5.*10/)
    expect(line.getAttribute('x2')).toBe('80')
  })

  it('a dash reset is written only below a dashed ancestor', () => {
    const { project } = importSvg(
      svg(`<g stroke="black"><path id="p" stroke="black" d="M5 10h80"/></g>
        <use href="#p" y="20" stroke-dasharray="6 4"/>`),
    )
    expect(exported(project, 'p').hasAttribute('stroke-dasharray')).toBe(false)
  })

  it('grouping layers that inherit a kept paint keeps it', () => {
    const source = svg(`<g id="g" color="red" stroke="currentColor" fill="url(#dots)">
      <path id="a" d="M0 10h80"/><path id="b" d="M0 20h80"/></g>`)
    const { project } = importSvg(source)
    const viaCommand = GroupCommand(['a', 'b']).apply(project)
    const viaAgent = applySvgOpsWith(project, [{ op: 'group', ids: ['a', 'b'], id: 'n' }])
    if ('failure' in viaAgent) throw new Error(JSON.stringify(viaAgent.failure))
    for (const grouped of [viaCommand, viaAgent.project]) {
      const group = exported(grouped, 'a').parentElement!
      expect(group.getAttribute('id')).not.toBe('g')
      expect(group.hasAttribute('stroke')).toBe(false)
      expect(group.hasAttribute('fill')).toBe(false)
      expect(exportedStroke(grouped, 'a', ['stroke', 'fill'])).toEqual({})
      expect(exportedStroke(grouped, 'g', ['stroke', 'fill', 'color'])).toEqual({
        stroke: 'currentColor',
        fill: 'url(#dots)',
        color: 'red',
      })
    }
  })

  it('a layer leaving its group takes the kept paint it inherited', () => {
    const { project } = importSvg(
      svg(`<g id="g" color="red" stroke="url(#dots)" stroke-width="3" stroke-linecap="round" fill="currentColor">
        <path id="a" d="M0 0h9"/><path id="b" d="M0 5h9" stroke-width="7"/></g>`),
    )
    const expected = {
      stroke: 'url(#dots)',
      'stroke-width': '3',
      'stroke-linecap': 'round',
      fill: 'currentColor',
      color: 'red',
    }
    const names = [...PARTS, 'fill', 'color']
    const ungrouped = applySvgOpsWith(project, [{ op: 'ungroup', id: 'g' }])
    if ('failure' in ungrouped) throw new Error(JSON.stringify(ungrouped.failure))
    expect(exportedStroke(ungrouped.project, 'a', names)).toEqual(expected)
    expect(exportedStroke(ungrouped.project, 'b', names)).toEqual({
      ...expected,
      'stroke-width': '7',
    })
    const moved = ReorderCommand('a', null, 0).apply(project)
    expect(exportedStroke(moved, 'a', names)).toEqual(expected)
  })

  it('a boolean result keeps the first shape’s kept paint and parts', async () => {
    const { project } = importSvg(
      svg(`<rect id="r1" width="10" height="10" fill="none" stroke="currentColor" stroke-width="4"/>
        <rect id="r2" x="5" width="10" height="10"/>`),
    )
    const result = await applySvgOps(project, [
      { op: 'boolean', ids: ['r1', 'r2'], mode: 'union', id: 'u' },
    ])
    if ('failure' in result) throw new Error(JSON.stringify(result.failure))
    const markup = exportStaticSvg(result.project)
    const path = new DOMParser().parseFromString(markup, 'image/svg+xml').querySelector('path')!
    expect(path.getAttribute('fill')).toBe('none')
    expect(path.getAttribute('stroke')).toBe('currentColor')
    expect(path.getAttribute('stroke-width')).toBe('4')
  })

  it('the canvas draws the root’s kept paint as the export writes it', () => {
    const { project } = importSvg(
      svg(`<path id="p" d="M0 0h9"/>`, 'viewBox="0 0 100 100" color="red" stroke="currentColor"'),
    )
    expect(exported(project, 'p').hasAttribute('stroke')).toBe(false)
    expect(rootPaintAttributes(project)).toEqual({ color: 'red', stroke: 'currentColor' })
  })

  it('an animated kept width is drawn and exported at the playhead', () => {
    const { project } = importSvg(
      svg(`<path id="p" d="M0 0h50" stroke="currentColor" stroke-width="2"/>`),
    )
    const keyed = applySvgOpsWith(project, [
      {
        op: 'setKeys',
        node: 'p',
        property: 'strokeWidth',
        keys: [
          { time: 0, value: 2 },
          { time: 1000, value: 12 },
        ],
      },
    ])
    if ('failure' in keyed) throw new Error(JSON.stringify(keyed.failure))
    expect(exported(keyed.project, 'p', 1000).getAttribute('stroke-width')).toBe('12')
    const shown = displayProjectAt(keyed.project, 1000).nodes.p!
    expect(shapeAttributes(shown)['stroke-width']).toBe('12')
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
