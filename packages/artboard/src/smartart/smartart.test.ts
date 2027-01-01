// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { createDiagram, DiagramOpError } from '@gladoffice/diagram-core'
import { SMARTART_LAYOUTS, smartArt } from './smartart'
import { editDiagram, syncDiagramText } from './element'
import { isDiagram, nodeOfChild } from './find'
import type { GroupElement, ShapeElement, TextElement } from '../types'
import { createText } from '../utils/factory'
import { sanitizeLayout } from '../layout/sanitize'
import { convertGroup } from '../layout/convert'
import { estimateTextHeight } from '../layout/cut'

const texts = (g: GroupElement) => g.children.filter((c): c is TextElement => c.type === 'text')

describe('SmartArt', () => {
  it('every layout is a group of shapes with text in its box', () => {
    for (const { id } of SMARTART_LAYOUTS) {
      const g = smartArt(id, 1200, 700, 'Text')
      expect(isDiagram(g), id).toBe(true)
      expect(texts(g).length, id).toBeGreaterThanOrEqual(3)
      for (const c of g.children) {
        expect(c.x, `${id} x`).toBeGreaterThanOrEqual(-1)
        expect(c.y, `${id} y`).toBeGreaterThanOrEqual(-1)
        if (c.rotation) continue
        expect(c.x + c.width, `${id} right`).toBeLessThanOrEqual(1201)
        expect(c.y + c.height, `${id} bottom`).toBeLessThanOrEqual(701)
      }
    }
  })

  it("a diagram group's children are its layout", () => {
    const g = smartArt('basic-pyramid', 900, 600, 'Text')
    const bands = g.children.filter((c) => c.type === 'shape')
    expect(bands.map((b) => b.width)).toEqual([300, 600, 900])
    expect((bands[0] as { path?: string }).path).toBe('M50 0L50 0L100 100L0 100Z')
    const org = smartArt('org-chart', 900, 600, 'Text')
    expect(org.children.filter((c) => c.type === 'line')).toHaveLength(5)
  })

  it('edited text is read back before an op', () => {
    const g = smartArt('basic-process', 900, 300, 'Text')
    if (!isDiagram(g)) throw new Error('not a diagram')
    texts(g)[1]!.text = 'Typed'
    const before = texts(g)[1]!.id
    const r = editDiagram(g, { op: 'add', after: 'n2', text: 'New' })
    expect(g.diagram.nodes.map((n) => n.text)).toEqual(['Text', 'Typed', 'New', 'Text'])
    expect(texts(g).map((t) => t.text)).toEqual(['Text', 'Typed', 'New', 'Text'])
    // a node keeps its text box id; the new one is reported
    expect(texts(g)[1]!.id).toBe(before)
    expect(r.textId).toBe(texts(g)[2]!.id)
    expect(nodeOfChild(g, r.textId!)).toBe(r.nodeId)
  })

  it('a hand-deleted text child keeps the model text', () => {
    const g = smartArt('basic-list', 900, 300, 'Text', createDiagram('basic-list', ['A', 'B']))
    if (!isDiagram(g)) throw new Error('not a diagram')
    texts(g)[0]!.text = 'Typed'
    g.children = g.children.filter((c) => c.type !== 'text' || c.text !== 'B')
    // only the deleted box's node keeps its stored text
    expect(syncDiagramText(g).nodes.map((n) => n.text)).toEqual(['Typed', 'B'])
    editDiagram(g, { op: 'setLayout', layout: 'basic-matrix' })
    expect(texts(g).map((t) => t.text)).toEqual(['Typed', 'B'])
  })

  it('nodes are matched to their children by id, not by z-order', () => {
    const g = smartArt('basic-venn', 600, 400, 'Text')
    if (!isDiagram(g)) throw new Error('not a diagram')
    texts(g).forEach((t, i) => (t.text = `T${i}`))
    g.children.reverse()
    editDiagram(g, { op: 'add', text: 'New' })
    expect(g.diagram.nodes.map((n) => n.text)).toEqual(['T0', 'T1', 'T2', 'New'])
  })

  it("a node op keeps each child's own look; a new layout gives its colours", () => {
    const g = smartArt('basic-process', 900, 300, 'Text')
    if (!isDiagram(g)) throw new Error('not a diagram')
    const t = texts(g)[0]!
    Object.assign(t, { color: '#ff0000', fontWeight: 700, fontFamily: 'Lora' })
    const shape = g.children.find((c) => c.type === 'shape')!
    Object.assign(shape, { fill: '#00ff00' })
    editDiagram(g, { op: 'add', after: 'n3', text: 'x' })
    expect(texts(g)[0]).toMatchObject({ color: '#ff0000', fontWeight: 700, fontFamily: 'Lora' })
    expect(g.children.find((c) => c.id === shape.id)).toMatchObject({ fill: '#00ff00' })
    editDiagram(g, { op: 'setLayout', layout: 'basic-cycle' })
    expect(texts(g)[0]).toMatchObject({ color: '#FFFFFF', fontFamily: 'Lora' })
    expect(g.children.find((c) => c.id === shape.id)).toMatchObject({ fill: '#4472C4' })
  })

  it('a node added to a recoloured diagram has a colour of it and a text that reads on it', () => {
    const g = smartArt('basic-process', 900, 300, 'Text')
    if (!isDiagram(g)) throw new Error('not a diagram')
    const shapes = () => g.children.filter((c): c is ShapeElement => c.type === 'shape')
    const own = new Set(Object.keys(g.diagramParts!).filter((id) => g.diagramParts![id]))
    for (const s of shapes()) if (own.has(s.id)) s.fill = '#FFE08A'
    const { textId } = editDiagram(g, { op: 'add', after: 'n3', text: 'x' })
    const node = g.diagramParts![textId!]
    expect(shapes().find((s) => g.diagramParts![s.id] === node)!.fill).toMatch(/^#ffe08a$/i)
    expect(texts(g).find((t) => t.id === textId)!.color).toBe('#262626')
  })

  it('a node op keeps what else is in the group, in its place, and draws the connectors anew', () => {
    const g = smartArt('basic-process', 900, 300, 'Text')
    if (!isDiagram(g)) throw new Error('not a diagram')
    const behind = createText({ text: 'Behind' })
    const above = createText({ text: 'Above' })
    g.children = [behind, ...g.children, above]
    editDiagram(g, { op: 'add', text: 'x' })
    editDiagram(g, { op: 'add', text: 'y' })
    expect(g.children.at(0)?.id).toBe(behind.id)
    expect(g.children.at(-1)?.id).toBe(above.id)
    const arrows = g.children.filter((c) => c.type === 'shape' && c.shapeId === 'arrow-right')
    expect(arrows).toHaveLength(4)
  })

  it('a remote node picture is never drawn or kept', () => {
    const g = smartArt('basic-process', 900, 300, 'Text') as GroupElement & Record<string, unknown>
    const stored = JSON.parse(JSON.stringify(g)) as Record<string, unknown>
    const nodes = (stored.diagram as { nodes: { picture?: string }[] }).nodes
    nodes[0]!.picture = 'https://tracker.example/p.png'
    nodes[1]!.picture = 'data:image/png;base64,AA=='
    sanitizeLayout(stored, 'group')
    const read = (stored.diagram as { nodes: { picture?: string }[] }).nodes
    expect(read[0]!.picture).toBeUndefined()
    expect(read[1]!.picture).toBe('data:image/png;base64,AA==')
    // applied directly (not read from a file), the element still refuses to draw it
    if (!isDiagram(g)) throw new Error('not a diagram')
    editDiagram(g, { op: 'setPicture', id: 'n1', picture: 'https://tracker.example/p.png' })
    expect(g.children.some((c) => c.type === 'image')).toBe(false)
  })

  it('a right-to-left diagram runs from the right, and a text of the other direction turns it', () => {
    const arabic = createDiagram('chevron-process', ['بحث', 'تصميم', 'إطلاق'])
    const g = smartArt('chevron-process', 900, 300, '', arabic)
    if (!isDiagram(g)) throw new Error('not a diagram')
    const xs = () => texts(g).map((t) => t.x)
    const falling = (n: number[]) => n.every((x, i) => i === 0 || x < n[i - 1]!)
    expect(falling(xs())).toBe(true)
    expect(g.children.filter((c) => c.type === 'shape').map((c) => c.rotation)).toEqual([
      180, 180, 180,
    ])
    expect(texts(g).every((t) => t.rotation === 0 && t.paragraphs?.[0]?.rtl)).toBe(true)
    // the first letter with a direction says it, also when typed into the box
    texts(g)[0]!.text = 'Research'
    delete texts(g)[0]!.paragraphs
    editDiagram(g, { op: 'setText', id: 'n2', text: 'Design' })
    expect(falling(xs().reverse())).toBe(true)
    expect(g.children.every((c) => c.rotation === 0)).toBe(true)
    expect(texts(g).map((t) => !!t.paragraphs?.[0]?.rtl)).toEqual([false, false, true])
  })

  it('each paragraph of a node has the direction of its own letters', () => {
    const g = smartArt('basic-list', 900, 300, '', createDiagram('basic-list', ['خطة\nReady?']))
    if (!isDiagram(g)) throw new Error('not a diagram')
    const rtl = () => texts(g)[0]!.paragraphs?.map((p) => !!p.rtl)
    expect(rtl()).toEqual([true, false])
    editDiagram(g, { op: 'setText', id: 'n1', text: 'Ready?\nخطة' })
    expect(rtl()).toEqual([false, true])
  })

  it('a kept text box changes sides with its diagram, centred text stays', () => {
    const diagram = createDiagram('vertical-bullet-list', ['Plan', 'Scope'], [0, 1])
    const g = smartArt('vertical-bullet-list', 900, 400, '', diagram)
    if (!isDiagram(g)) throw new Error('not a diagram')
    const sides = () => texts(g).map((t) => t.align)
    const was = sides()
    expect(was).toContain('left')
    editDiagram(g, { op: 'setText', id: 'n1', text: 'خطة' })
    expect(sides()).toEqual(was.map((a) => (a === 'left' ? 'right' : a)))
    editDiagram(g, { op: 'setText', id: 'n1', text: 'Plan' })
    expect(sides()).toEqual(was)
    expect(texts(g)[0]!.paragraphs?.[0]?.rtl).toBeFalsy()
  })

  it('every op re-lays out the group in its box', () => {
    const g = smartArt('org-chart', 800, 500, 'Text')
    if (!isDiagram(g)) throw new Error('not a diagram')
    editDiagram(g, { op: 'add', after: 'n2', child: true, text: 'x' })
    editDiagram(g, { op: 'demote', id: 'n3' })
    editDiagram(g, { op: 'setLayout', layout: 'radial' })
    expect(texts(g).map((t) => t.text)).toEqual(['Text', 'Text', 'x', 'Text', 'Text'])
    expect(() => editDiagram(g, { op: 'promote', id: 'n1' })).toThrow(DiagramOpError)
  })

  it('auto layout on a diagram group makes it a plain group', () => {
    const g = smartArt('basic-process', 900, 300, 'Text')
    const flow = convertGroup(g, (el, w, s) => estimateTextHeight(el, w, s))
    expect(flow.autoLayout).toBeDefined()
    expect(flow.diagram).toBeUndefined()
    expect(flow.diagramParts).toBeUndefined()
    expect(isDiagram({ ...g, autoLayout: flow.autoLayout })).toBe(false)
  })

  it('text typed into a file’s own drawing makes the diagram plain shapes', () => {
    const g = smartArt('basic-list', 900, 300, '', createDiagram('basic-list', ['A b', 'C\nD']))
    delete g.diagramParts
    texts(g)[0]!.text = 'A  b'
    expect(isDiagram(g)).toBe(true)
    texts(g)[1]!.text = 'C\nTyped'
    expect(isDiagram(g)).toBe(false)
  })

  it('the .glad reader keeps a diagram and repairs its outline', () => {
    const g = smartArt('basic-venn', 600, 400, 'Text') as unknown as Record<string, unknown>
    const stored = JSON.parse(JSON.stringify(g)) as Record<string, unknown>
    ;(stored.diagram as { nodes: { level: number }[] }).nodes[0]!.level = 3
    sanitizeLayout(stored, 'group')
    expect((stored.diagram as { nodes: { level: number }[] }).nodes[0]!.level).toBe(0)
    const shape = { diagram: g.diagram }
    sanitizeLayout(shape, 'element')
    expect(shape.diagram).toBeUndefined()
  })
})
