// SPDX-License-Identifier: Apache-2.0
// End markers (docs/spec/svg-effects.md, Markers).
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import PropertiesPanel from '../components/PropertiesPanel/PropertiesPanel.svelte'
import { pickOption } from '../components/PropertiesPanel/select-testing'
import { loadLazyParts } from '../lazy-parts'
import { createBlankProject, createLine, DEFAULT_STROKE } from '../model/factories'
import type { Project, SceneNode } from '../model/types'
import { Editor, editorContext } from '../store/editor.svelte'
import { enterMode } from '../store/mode'
import { exportLottie } from './lottie-export'
import { importSvg } from './svg-import'
import { exportStaticSvg } from './svg-export'
import { readSvgFile, serializeSvgFile } from './svg-file'

// the marker fields load on first use (lazy-parts.ts): here at once
beforeAll(loadLazyParts)
afterEach(() => document.body.replaceChildren())

function drawing(...nodes: SceneNode[]): Project {
  return {
    ...createBlankProject(),
    nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
    rootIds: nodes.map((node) => node.id),
  }
}

const stroke = { ...DEFAULT_STROKE, paint: { kind: 'solid' as const, color: '#cc0000' }, width: 3 }
const arrowLine = (extra: Partial<SceneNode> = {}) =>
  ({ ...createLine({ id: 'l', x2: 100, y2: 0, stroke }), ...extra }) as SceneNode

const parse = (svg: string) => new DOMParser().parseFromString(svg, 'image/svg+xml')

describe('end markers', () => {
  it('an end marker exports a marker element in the stroke colour, four stroke widths wide', () => {
    const document = parse(exportStaticSvg(drawing(arrowLine({ markerEnd: 'triangle' }))))
    const line = document.querySelector('line')!
    const id = /url\(#([^)]+)\)/.exec(line.getAttribute('marker-end')!)![1]
    const marker = document.getElementById(id)!
    expect(marker.localName).toBe('marker')
    expect(marker.getAttribute('markerUnits')).toBe('strokeWidth')
    expect(marker.getAttribute('markerWidth')).toBe('4')
    expect(marker.getAttribute('data-gladoffice-marker')).toBe('triangle')
    expect(marker.querySelector('path')!.getAttribute('fill')).toBe('#cc0000')
  })

  it('the start marker turns round and a layer without a stroke draws none', () => {
    const svg = exportStaticSvg(drawing(arrowLine({ markerStart: 'arrow' })))
    expect(svg).toContain('orient="auto-start-reverse"')
    expect(svg).toContain('marker-start="url(#marker-start-1)"')
    const bare = exportStaticSvg(drawing(arrowLine({ markerStart: 'arrow', stroke: null })))
    expect(bare).not.toContain('<marker')
  })

  it('markers survive save and reopen, and the plain artwork opens with them', () => {
    const project = drawing(arrowLine({ markerStart: 'circle', markerEnd: 'arrow' }))
    const reopened = readSvgFile(serializeSvgFile(project), 'a.svg').project.nodes.l!
    expect(reopened).toMatchObject({ markerStart: 'circle', markerEnd: 'arrow' })
    const plain = importSvg(exportStaticSvg(project)).project
    const line = Object.values(plain.nodes).find((node) => node.type === 'line')!
    expect(line).toMatchObject({ markerStart: 'circle', markerEnd: 'arrow' })
    expect(line.attrs?.['marker-end']).toBeUndefined()
    expect(plain.preserved?.defs ?? '').not.toContain('<marker')
  })

  it('a new marker takes no id a kept definition has', () => {
    const second = { ...arrowLine({ markerEnd: 'triangle' }), id: 'second' } as SceneNode
    const project: Project = {
      ...drawing(arrowLine({ markerEnd: 'triangle' }), second),
      preserved: {
        rootAttributes: {},
        head: [],
        defs: '<marker id="marker-end-2"><circle r="3" fill="red"/></marker>',
      },
    }
    const document = parse(exportStaticSvg(project))
    for (const line of document.querySelectorAll('line')) {
      const id = /url\(#([^)]+)\)/.exec(line.getAttribute('marker-end')!)![1]
      expect(document.querySelectorAll(`[id="${id}"]`)).toHaveLength(1)
      expect(document.getElementById(id)!.getAttribute('data-gladoffice-marker')).toBe('triangle')
    }
  })

  it('a marker from another tool stays verbatim', () => {
    const { project } = importSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><defs><marker id="m"><path d="M0 0 L5 5"/></marker></defs><path id="p" d="M0 0 L5 0" stroke="#000" marker-end="url(#m)"/></svg>',
    )
    expect(project.nodes.p!.markerEnd).toBeUndefined()
    expect(project.nodes.p!.attrs?.['marker-end']).toBe('url(#m)')
  })

  it('an arrowhead of this editor on a currentColor line stays as it was written', () => {
    const plain = exportStaticSvg(drawing(arrowLine({ markerEnd: 'arrow' })))
    const document = parse(
      exportStaticSvg(
        importSvg(plain.replace(' stroke="#cc0000" stroke-width="3"', ' stroke="currentColor"'))
          .project,
      ),
    )
    const line = document.querySelector('line')!
    expect(line.getAttribute('stroke')).toBe('currentColor')
    const id = /url\(#([^)]+)\)/.exec(line.getAttribute('marker-end') ?? '')?.[1]
    expect(document.getElementById(id ?? '')?.localName).toBe('marker')
  })

  it('the Lottie export warns once about markers', () => {
    const second = { ...arrowLine({ markerEnd: 'bar' }), id: 'second' } as SceneNode
    const { warningMessages } = exportLottie(drawing(arrowLine({ markerEnd: 'arrow' }), second))
    expect(
      warningMessages.filter((message) => message.key === 'io.lottie.markersIgnored'),
    ).toHaveLength(1)
  })

  it("the Start and End marker dropdowns set the line's markers", async () => {
    const editor = new Editor()
    editor.document.replaceProject(drawing(arrowLine()), true)
    enterMode(editor, 'design')
    editor.selection.select(['l'])
    const view = render(PropertiesPanel, { context: editorContext(editor) })
    flushSync()
    await pickOption(() => view.getByRole('combobox', { name: 'End marker' }), 'triangle')
    expect(editor.document.project.nodes.l!.markerEnd).toBe('triangle')
    expect(view.getByRole('combobox', { name: 'Start marker' })).toBeTruthy()
  })
})
