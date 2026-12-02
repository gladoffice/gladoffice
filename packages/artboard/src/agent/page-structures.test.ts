// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Page structures for websites and apps (docs/spec/agent-editors.md, Design and Slides ›
// Page structures): the guide lines and their worked op sequences.
import { describe, expect, it } from 'vitest'
import { readGuide } from '@gladoffice/platform/op-catalog'
import type { ArtboardDocument, CanvasElement, GroupElement } from '../types'
import { createDocument } from '../utils/factory'
import { applyDesignOps, designOpCatalogBody } from './design-ops'
import { PAGE_STRUCTURES, STRUCTURE_EXAMPLES } from './page-structures'
import { artboardGuideTopics } from './tools'
import { buildHtmlFiles } from '../export/html/bundle'

const blankSite = (): ArtboardDocument => ({
  ...createDocument({ width: 1440, height: 900 }),
  kind: 'site',
})

function find(list: readonly CanvasElement[], id: string): CanvasElement | undefined {
  for (const el of list) {
    if (el.id === id) return el
    if (el.type === 'group') {
      const hit = find(el.children, id)
      if (hit) return hit
    }
  }
  return undefined
}

function run(ops: object[]) {
  const r = applyDesignOps(blankSite(), ops)
  if ('failure' in r) throw new Error(r.failure.error)
  const els = r.doc.pages[0]!.elements
  return (id: string) => find(els, id) as GroupElement
}

describe('page structures', () => {
  it('the layout guide names every page structure, independent of style', () => {
    const layout = readGuide(artboardGuideTopics(), { topic: 'layout' }).output
    for (const name of [
      'Dashboard',
      'Data table',
      'Timeline',
      'Auth',
      'Pricing',
      'Card stack',
      'Fixed sidebar',
      'F-pattern',
      'Z-pattern',
      'Holy grail',
    ])
      expect(layout, name).toContain(`- ${name}`)
    expect(layout).toContain('its style (colour, type, surface) is separate and never changes them')
    for (const line of PAGE_STRUCTURES) expect(layout).toContain(line)
  })

  it('the worked sequences are the layout examples and name only design ops', () => {
    const catalog = designOpCatalogBody()
    const ops = new Set(catalog.ops.map((e) => e.op))
    const examples = (op: string) => catalog.ops.find((e) => e.op === op)!.examples
    expect(examples('setAutoLayout')).toEqual([JSON.stringify(STRUCTURE_EXAMPLES.fixedSidebar)])
    expect(examples('setSizing')).toEqual([JSON.stringify(STRUCTURE_EXAMPLES.pricing)])
    expect(examples('setBreakpoint')).toEqual([JSON.stringify(STRUCTURE_EXAMPLES.holyGrail)])
    for (const seq of Object.values(STRUCTURE_EXAMPLES))
      for (const op of seq) expect(ops.has(op.op), op.op).toBe(true)
  })

  it('a fixed sidebar: a row of a fixed sidebar and a main area that fills; a menu at tablet', () => {
    const at = run(STRUCTURE_EXAMPLES.fixedSidebar)
    expect(at('shell').autoLayout?.direction).toBe('row')
    expect(at('sidebar').autoLayout?.direction).toBe('column')
    expect(at('sidebar').layout?.width).toBe('fixed')
    expect(at('main').layout?.width).toBe('fill')
    expect(at('sidebar').responsive?.tablet?.collapse).toBe(true)
  })

  it('pricing: equal plan columns; at phone a column with the recommended plan first', () => {
    const at = run(STRUCTURE_EXAMPLES.pricing)
    expect(at('plans').autoLayout?.direction).toBe('row')
    for (const id of ['planA', 'planB', 'planC'])
      expect(at(id).layout).toMatchObject({ width: 'fill', grow: 1 })
    expect(at('plans').responsive?.phone?.autoLayout?.direction).toBe('column')
    expect(at('planB').responsive?.phone?.order).toBe(0)
  })

  it('holy grail: header, a row of navigation, main and aside, footer; the aside hides at tablet', () => {
    const at = run(STRUCTURE_EXAMPLES.holyGrail)
    expect(at('page').autoLayout?.direction).toBe('column')
    expect(at('columns').autoLayout?.direction).toBe('row')
    // navigation, main and aside in that order inside the row (the converter may wrap them)
    const inRow = ['menu', 'content', 'aside'].map((id) => find(at('columns').children, id)!)
    expect(inRow.every(Boolean)).toBe(true)
    expect(inRow.map((el) => el.x)).toEqual([...inRow.map((el) => el.x)].sort((a, b) => a - b))
    expect(at('content').layout?.width).toBe('fill')
    expect(at('aside').responsive?.tablet?.hidden).toBe(true)
    expect(at('columns').responsive?.phone?.autoLayout?.direction).toBe('column')
  })

  /** the example applied on a blank website, exported as HTML */
  function exported(ops: object[]): { doc: ArtboardDocument; html: string } {
    const r = applyDesignOps(blankSite(), ops)
    if ('failure' in r) throw new Error(r.failure.error)
    return { doc: r.doc, html: buildHtmlFiles(r.doc, 'site').get('index.html') as string }
  }

  it('each worked sequence exports a page that reflows at its breakpoints', () => {
    for (const [name, ops] of Object.entries(STRUCTURE_EXAMPLES)) {
      const { doc, html } = exported(ops)
      expect(doc.pages[0]!.autoLayout, name).toBeTruthy()
      expect(html, name).toContain('@media (max-width:1023.98px){')
    }
    // pricing: the plans become a column at phone
    const { html } = exported(STRUCTURE_EXAMPLES.pricing)
    const phone = html.slice(html.lastIndexOf('@media (max-width:639.98px){'))
    expect(phone).toMatch(/\[data-el-id="plans"\]>\.al-in\{[^}]*flex-direction:column/)
  })

  it('the fixed sidebar exports its menu at tablet: its items are links', () => {
    const { html } = exported(STRUCTURE_EXAMPLES.fixedSidebar)
    expect(html).toContain('<details class="al-menu"')
  })
})
