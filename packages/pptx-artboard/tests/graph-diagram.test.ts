// SPDX-License-Identifier: Apache-2.0
// Mind maps and flowcharts in PowerPoint files (docs/spec/diagrams.md, Files).
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  createPage,
  smartArt,
  type GroupElement,
  type LineElement,
} from '@gladoffice/artboard/model'
import { diagramFromText, type DiagramLayout } from '@gladoffice/diagram-core'
import { openPptx } from '@gladoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx } from '../src/index'

const FLOW = '(Start)\nWrite\nGood? -> [No] Write\n  [Yes] Print\n(End)'
const OUTLINES: [DiagramLayout, string][] = [
  ['flowchart-down', FLOW],
  ['flowchart-right', FLOW],
  ['mind-map', 'Root\n  A\n    a1\n  B'],
]

const deck = () => {
  const doc = createDocument({ width: 1920, height: 1080, name: 'Diagrams' })
  doc.pages = OUTLINES.map(([layout, text]) => {
    const page = createPage()
    const group = smartArt(layout, 1200, 800, '', diagramFromText(layout, text))
    page.elements.push({ ...group, x: 300, y: 100 })
    return page
  })
  return doc
}
const lines = (g: GroupElement) => g.children.filter((c): c is LineElement => c.type === 'line')

describe('mind maps and flowcharts in PowerPoint', () => {
  it('a flowchart is shapes with text and joined connectors in PowerPoint', async () => {
    const { bytes, notice } = await exportPptx(deck())
    expect(notice.map((n) => n.kind)).toEqual(Array(3).fill('smartart-shapes'))
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const { archive } = await openPptx(bytes)
    const slide = archive.readText('ppt/slides/slide1.xml')!
    const connectors = slide.match(/<p:cxnSp>[\s\S]*?<\/p:cxnSp>/g)!
    expect(connectors.length).toBeGreaterThanOrEqual(5)
    const ids = new Set([...slide.matchAll(/<p:cNvPr id="(\d+)"/g)].map((m) => m[1]!))
    for (const c of connectors) {
      const [from, to] = [/<a:stCxn id="(\d+)"/, /<a:endCxn id="(\d+)"/].map((r) => r.exec(c)![1]!)
      expect(ids.has(from) && ids.has(to)).toBe(true)
    }
    expect(slide).toContain('prst="flowChartDecision"')
    expect(slide).toContain('prst="flowChartTerminator"')
    expect([...archive.entries.keys()].some((p) => p.startsWith('ppt/diagrams/'))).toBe(false)
  })

  it('a bent connector keeps its bend through PowerPoint', async () => {
    const doc = deck()
    const { doc: back } = await importPptx((await exportPptx(doc)).bytes)
    back.pages.forEach((page, i) => {
      const was = lines(doc.pages[i]!.elements[0] as GroupElement)
      const now = lines(page.elements.find((e) => e.type === 'group') as GroupElement)
      expect(now).toHaveLength(was.length)
      now.forEach((l, k) => {
        const { kind, vertical, bend = 0.5, start, end } = was[k]!.connector!
        expect(l.connector).toMatchObject({
          kind,
          ...(vertical && kind === 'elbow' ? { vertical } : {}),
        })
        expect(l.connector!.bend ?? 0.5).toBeCloseTo(bend, 2)
        expect([l.connector!.start?.site, l.connector!.end?.site]).toEqual([start!.site, end!.site])
      })
    })
  })
})
