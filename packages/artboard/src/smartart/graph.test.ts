// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it } from 'vitest'
import {
  diagramFromText,
  outlineText,
  type DiagramAction,
  type DiagramLayout,
} from '@gladoffice/diagram-core'
import { editor } from '../store/editorStore.svelte'
import { applyDesignOps } from '../agent/design-ops'
import { checkDesign } from '../agent/validate'
import { summarize } from '../agent/element-summary'
import { findMatches, replaceAll } from '../find/find'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import type {
  ArtboardDocument,
  GroupElement,
  LineElement,
  ShapeElement,
  TextElement,
} from '../types'
import { connectionSites, connectorEnds, connectorPath, routeConnectors } from '../utils/connectors'
import { clickTarget, doubleClick, firstChild, moveTargets } from '../utils/deep-select'
import { createDocument } from '../utils/factory'
import { OFFICE_THEME } from '../utils/theme'
import { branchTarget } from '../components/canvas/flowMove.svelte'
import { takers } from './branch-move'
import { diagramNode, diagramOf, type DiagramGroup } from './find'
import { graphLook } from './graph'
import { editSmartArt } from './panel'
import { smartArt } from './smartart'

const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value))
const run = (doc: ArtboardDocument, ops: unknown[]) => {
  const out = applyDesignOps(doc, ops)
  if ('failure' in out) throw new Error(JSON.stringify(out.failure))
  return out.doc
}
const FLOW = '(Start)\nWrite\nGood? -> [No] Write\n(End)'
const group = () => editor.doc.pages[0]!.elements[0] as GroupElement
const of = <T>(type: string) => group().children.filter((c) => c.type === type) as T[]
const shape = (node: string) =>
  of<ShapeElement>('shape').find((s) => group().diagramParts![s.id] === node)!
const text = (node: string) =>
  of<TextElement>('text').find((s) => group().diagramParts![s.id] === node)!
const act = (action: DiagramAction, node: string) => editSmartArt(text(node).id, action)
const add = (layout: DiagramLayout, outline: string) =>
  editor.addElements([
    smartArt(layout, 600, 500, '', diagramFromText(layout, outline), graphLook(editor.doc, 0)),
  ])

beforeEach(() => {
  editor.loadDoc(createDocument({ width: 1000, height: 800 }))
})

describe('mind maps and flowcharts on a page', () => {
  it('links are connectors glued to their nodes', () => {
    add('flowchart-down', FLOW)
    const byId = new Map(group().children.map((c) => [c.id, c]))
    const lines = of<LineElement>('line')
    expect(lines).toHaveLength(4)
    for (const l of lines) {
      const { start, end } = connectorEnds(l)
      const c = l.connector!
      const [from, to] = [c.start!, c.end!].map((e) => connectionSites(byId.get(e.id)!)[e.site]!)
      expect(Math.hypot(start.x - from!.x, start.y - from!.y)).toBeLessThanOrEqual(1)
      expect(Math.hypot(end.x - to!.x, end.y - to!.y)).toBeLessThanOrEqual(1)
      expect(l.endCap).toBe('triangle')
    }
    // the link back runs round the outside: its middle segment lies beyond both ends
    const back = lines.find((l) => l.connector!.end!.id === shape('n2').id && l.connector!.bend)!
    expect(back.connector!.bend! < 0 || back.connector!.bend! > 1).toBe(true)
    const xs = [...connectorPath(back).matchAll(/H(-?[\d.]+)/g)].map((m) => back.x + Number(m[1]))
    const boxes = of<ShapeElement>('shape')
    expect(
      xs[0]! < Math.min(...boxes.map((b) => b.x)) ||
        xs[0]! > Math.max(...boxes.map((b) => b.x + b.width)),
    ).toBe(true)
  })

  it('an ungrouped link keeps its way round when its nodes move', () => {
    add('flowchart-down', FLOW)
    const page = plain(editor.doc.pages[0]!)
    page.elements = plain(group().children)
    const back = page.elements.find(
      (e): e is LineElement =>
        e.type === 'line' && Math.abs((e.connector!.bend ?? 0.5) - 0.5) > 0.5,
    )!
    const lane = () => back.x + Number(/H(-?[\d.]+)/.exec(connectorPath(back))![1])
    const from = page.elements.find((e) => e.id === back.connector!.start!.id)!
    const to = page.elements.find((e) => e.id === back.connector!.end!.id)!
    const beyond = Math.abs(lane() - connectorEnds(back).start.x)
    // both sides level: a share of nothing would be nothing
    to.x = from.x + from.width - to.width
    from.width = to.width
    from.x = to.x
    routeConnectors(page)
    expect(Math.abs(lane() - connectorEnds(back).start.x)).toBeCloseTo(beyond, 0)
  })

  it("the look is the theme's and the user's own look stays", () => {
    const colors = { ...OFFICE_THEME.colors, accent1: '#7a1f3d', accent2: '#0b6e4f' }
    editor.mapDocument((d) => {
      d.theme = { ...OFFICE_THEME, colors, fonts: { major: 'Lora', minor: 'Lora' } }
      d.pages[0]!.background = '#101418'
    })
    add('mind-map', 'Root\n  A\n    a1\n  B')
    expect(shape('n1').fill).toMatch(/#7a1f3d/i)
    expect(shape('n2').fill).toMatch(/#0b6e4f/i)
    expect(text('n1').fontFamily).toBe('Lora')
    // a tint of the dark page, not of white
    expect(parseInt(String(shape('n3').fill).slice(1, 3), 16)).toBeLessThan(80)
    editor.updateElements([shape('n2').id], { fill: '#ffee00' })
    editor.updateElements([text('n2').id], { fontWeight: 700 })
    act('add', 'n4')
    expect(shape('n2').fill).toBe('#ffee00')
    expect(text('n2').fontWeight).toBe(700)
    // a node that goes one level down takes the look of its new place
    const solid = shape('n4').fill
    act('demote', 'n4')
    expect(shape('n4').fill).not.toBe(solid)
  })

  it('a changed kind takes its shape and colour', () => {
    add('flowchart-down', 'One\nTwo\nThree')
    const { id, fill } = shape('n2')
    act({ kind: 'decision' }, 'n2')
    expect(shape('n2')).toMatchObject({ id, shapeId: 'prst:flowChartDecision' })
    expect(shape('n2').fill).not.toBe(fill)
    act({ kind: 'step' }, 'n2')
    expect(shape('n2')).toMatchObject({ id, shapeId: 'rect', fill })
  })

  it('a label typed on the page is kept', () => {
    add('flowchart-down', 'Good?\n  [Yes] A\n  [No] B')
    const label = text('label:n2')
    expect(diagramOf(editor.page.elements, label.id)!.nodeId).toBe('n2')
    editor.updateElements([label.id], { text: 'Sure' })
    act('add', 'n3')
    expect(text('label:n2')).toMatchObject({ id: label.id, text: 'Sure' })
    expect(group().diagram!.nodes[1]!.label).toBe('Sure')
    // a deleted label is no label
    editor.deleteElements([text('label:n3').id])
    act('add', 'n3')
    expect(group().diagram!.nodes[2]!.label).toBeUndefined()
  })

  it('Tab, Enter and Delete add and remove nodes in one step each', () => {
    add('mind-map', 'Root\n  A\n  B')
    const steps = editor.past.length
    const key = (k: string, typing = false, init: KeyboardEventInit = {}) =>
      diagramNode.key!(
        editor.editingTextId ?? editor.selection[0]!,
        { key: k, ...init } as KeyboardEvent,
        typing,
      )
    const type = (value: string) =>
      editor.setEditedText(editor.editingTextId!, [{ runs: [{ text: value }] }])
    const outline = () => outlineText(group().diagram!)
    editor.select([text('n2').id])
    expect(key('Tab')).toBe(true)
    type('a1')
    expect(key('Enter', true)).toBe(true)
    type('a2')
    // a new node left empty goes again
    expect(key('Tab', true)).toBe(true)
    editor.stopTextEdit()
    expect(outline()).toBe('Root\n  A\n    a1\n    a2\n  B')
    expect(editor.past.length).toBe(steps + 2)
    editor.select([text('n1').id])
    expect(key('Enter')).toBe(true)
    type('C')
    editor.stopTextEdit()
    expect(outline()).toBe('Root\n  A\n    a1\n    a2\n  B\n  C')
    editor.select([text('n2').id])
    expect(key('ArrowDown', false, { altKey: true })).toBe(true)
    expect(outline()).toBe('Root\n  B\n  A\n    a1\n    a2\n  C')
    expect(key('Delete')).toBe(true)
    expect(outline()).toBe('Root\n  B\n  C')
    for (let i = 0; i < 5; i++) editor.undo()
    expect(outline()).toBe('Root\n  A\n  B')
    expect(editor.past.length).toBe(steps)
    // the root goes with the whole diagram
    editor.select([text('n1').id])
    expect(key('Delete')).toBe(true)
    expect(editor.page.elements).toHaveLength(0)
  })

  it('typed text makes room, and an emptied node stays', () => {
    add('mind-map', 'Root\n  A')
    const width = shape('n2').width
    editor.startTextEdit(text('n2').id)
    editor.setEditedText(text('n2').id, [{ runs: [{ text: 'A much longer branch' }] }])
    const steps = editor.past.length
    editor.stopTextEdit()
    expect(shape('n2').width).toBeGreaterThan(width * 1.5)
    expect(editor.past.length).toBe(steps + 1)
    editor.startTextEdit(text('n2').id)
    editor.setEditedText(text('n2').id, [{ runs: [{ text: '' }] }])
    editor.stopTextEdit()
    expect(text('n2').text).toBe('')
    expect(group().diagram!.nodes[1]!.text).toBe('')
  })

  it('a node picture is an image in its box', () => {
    const picture =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    add('mind-map', 'Root\n  A')
    act({ picture }, 'n2')
    expect(of<{ src: string }>('image').map((i) => i.src)).toEqual([picture])
  })

  it('an edit that typed nothing is no step', () => {
    add('flowchart-down', 'A\nB')
    act('add', 'n2')
    editor.undo()
    const [past, future] = [editor.past.length, editor.future.length]
    editor.startTextEdit(text('n1').id)
    editor.stopTextEdit()
    expect([editor.past.length, editor.future.length]).toEqual([past, future])
  })

  it('a changed text keeps the runs beside what changed', () => {
    for (const layout of ['mind-map', 'basic-process'] as const) {
      add(layout, 'Read docs\nB')
      const bold = { text: 'docs', fontWeight: 700, href: 'https://example.com' }
      editor.setEditedText(text('n1').id, [{ runs: [{ text: 'Read ' }, bold] }])
      act({ outline: 'Open docs\nB' }, 'n1')
      expect(text('n1').text).toBe('Open docs')
      expect(text('n1').paragraphs![0]!.runs.at(-1)).toMatchObject(bold)
    }
  })

  it('a flowchart that was a pyramid for a while has its shapes again', () => {
    add('flowchart-down', '(Start)\nGood?\nC')
    act({ layout: 'basic-pyramid' }, 'n1')
    act({ layout: 'flowchart-down' }, 'n1')
    expect(['n1', 'n2', 'n3'].map((n) => [shape(n).shapeId, shape(n).path])).toEqual([
      ['prst:flowChartTerminator', undefined],
      ['prst:flowChartDecision', undefined],
      ['rect', undefined],
    ])
  })

  it('Alt with the arrow away from the root moves a branch a level down, on either side', () => {
    const key = (k: string) =>
      diagramNode.key!(editor.selection[0]!, { key: k, altKey: true } as KeyboardEvent)
    for (const [outline, first] of [
      ['Plan\n  A\n    a\n    b\n  B\n    c\n    d', 'ArrowRight'],
      ['الخطة\n  أ\n    ب\n    ت\n  ث\n    ج\n    ح', 'ArrowLeft'],
    ] as const) {
      editor.loadDoc(createDocument({ width: 1000, height: 800 }))
      add('mind-map', outline)
      const second = first === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft'
      // n4 is under the first main branch, n7 under the one at the other side of the root
      for (const [node, out] of [
        ['n4', first],
        ['n7', second],
      ] as const) {
        editor.select([text(node).id])
        expect(shape(node).x < shape('n1').x).toBe(out === 'ArrowLeft')
        const level = () => group().diagram!.nodes.find((n) => n.id === node)!.level
        expect(key(out)).toBe(true)
        expect(level()).toBe(3)
        editor.undo()
        editor.select([text(node).id])
        expect(key(out === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft')).toBe(true)
        expect(level()).toBe(1)
        editor.undo()
      }
    }
  })

  it('a branch is carried to another node by keyboard in one step', () => {
    add('mind-map', 'Root\n  A\n    a1\n  B\n  C')
    const steps = editor.past.length
    const outline = () => outlineText(group().diagram!)
    const key = (k: string, init: KeyboardEventInit = {}) =>
      diagramNode.key!(editor.selection[0]!, { key: k, ...init } as KeyboardEvent)
    editor.select([text('n2').id])
    expect(key('Enter', { altKey: true })).toBe(true)
    expect(branchTarget()).toBe(shape('n1').id)
    expect(key('ArrowDown')).toBe(true)
    expect(branchTarget()).toBe(shape('n4').id)
    expect(key('ArrowRight')).toBe(true)
    expect(key('ArrowRight')).toBe(true)
    expect(branchTarget()).toBe(shape('n5').id)
    expect(key('Enter')).toBe(true)
    expect(outline()).toBe('Root\n  B\n  C\n    A\n      a1')
    expect(branchTarget()).toBeNull()
    expect(editor.past.length).toBe(steps + 1)
    // put back by another selection (Esc) and by any other key
    expect(key('Enter', { altKey: true })).toBe(true)
    editor.select([group().id])
    expect(branchTarget()).toBeNull()
    editor.select([text('n2').id])
    expect(key('ArrowDown')).toBe(false)
    editor.undo()
    expect(outline()).toBe('Root\n  A\n    a1\n  B\n  C')
  })

  it('a collapsed branch keeps its own look and text', () => {
    add('mind-map', 'Root\n  A\n    a1\n  B')
    editor.updateElements([shape('n3').id], { fill: '#ffee00' })
    const ids = [shape('n3').id, text('n3').id]
    editor.select([text('n2').id])
    const key = (init: Partial<KeyboardEvent>) =>
      diagramNode.key!(editor.selection[0]!, init as KeyboardEvent)
    expect(key({ key: '.', code: 'Period', altKey: true })).toBe(true)
    expect(text('more:n2').text).toBe('+1')
    expect([shape('n3').hidden, text('n3').hidden]).toEqual([true, true])
    const visible = () => group().children.filter((c) => !c.hidden)
    // three nodes, two links and the number
    expect(visible()).toHaveLength(9)
    act('add', 'n4')
    expect(shape('n3')).toMatchObject({ hidden: true, fill: '#ffee00' })
    // the number opens the branch and takes no text
    const count = text('more:n2').id
    expect(doubleClick(editor.page, count, null, [group().id])).toEqual({
      kind: 'select',
      id: count,
    })
    // one click is enough, where a click on a node selects the diagram
    expect(clickTarget(editor.page, count, null)).toBe(count)
    expect(clickTarget(editor.page, text('n2').id, null)).toBe(group().id)
    editor.select([count])
    expect(key({ key: 'x' })).toBe(true)
    expect(key({ key: 'Enter' })).toBe(true)
    expect([shape('n3').id, text('n3').id]).toEqual(ids)
    expect(shape('n3').fill).toBe('#ffee00')
    expect(visible()).toHaveLength(group().children.length)
    expect(of<TextElement>('text').some((t) => t.text === '+1')).toBe(false)
    // a branch that was never opened survives a file
    act('collapse', 'n2')
    const g = parseGladOfficeFile(serializeDoc(editor.doc)).pages[0]!.elements[0] as GroupElement
    expect(g.diagram).toEqual(plain(group().diagram))
    expect(g.children.filter((c) => c.hidden)).toHaveLength(3)
  })

  it('a link keeps its own colour and width', () => {
    const line = (part: string) =>
      of<LineElement>('line').find((l) => group().diagramParts![l.id] === part)!
    add('mind-map', 'Root\n  A\n    a1\n  B')
    const was = line('line:n3')
    editor.updateElements([was.id], { stroke: '#ff0000', strokeWidth: 9 })
    act('add', 'n4')
    act({ moveTo: 'n4' }, 'n3')
    expect(line('line:n3')).toMatchObject({ id: was.id, stroke: '#ff0000', strokeWidth: 9 })
    expect(line('line:n3').connector!.start!.id).toBe(shape('n4').id)
    // the links nobody touched keep the layout's look
    expect(line('line:n5').stroke).not.toBe('#ff0000')
    // a line is of no node: the panel acts on the root, a drag moves the diagram
    expect(diagramOf(editor.page.elements, was.id)!.nodeId).toBe('n1')
    act('collapse', 'n4')
    act('expand', 'n4')
    expect(line('line:n3')).toMatchObject({ id: was.id, stroke: '#ff0000', strokeWidth: 9 })
  })

  it('a link that is not the way into a step keeps its look, and a new one is as wide', () => {
    const line = (part: string) =>
      of<LineElement>('line').find((l) => group().diagramParts![l.id] === part)!
    add('flowchart-down', '(Start)\nPack\nGood? -> [No] Pack\n(End)')
    editor.updateElements(
      of<LineElement>('line').map((l) => l.id),
      { strokeWidth: 7 },
    )
    editor.updateElements([line('line:n3>n2').id], { stroke: '#ff0000' })
    act('add', 'n2')
    expect(line('line:n3>n2')).toMatchObject({ stroke: '#ff0000', strokeWidth: 7 })
    expect(of<LineElement>('line').map((l) => l.strokeWidth)).toEqual([7, 7, 7, 7, 7])
    // another layout gives all its look
    act({ layout: 'mind-map' }, 'n2')
    expect(of<LineElement>('line').some((l) => l.endCap === 'triangle')).toBe(false)
  })

  it('another layout shows what was collapsed', () => {
    const hidden = () => group().children.filter((c) => c.hidden).length
    add('mind-map', 'Root\n  A\n    a1\n  B')
    act({ picture: 'data:image/png;base64,AAAA' }, 'n3')
    act('collapse', 'n2')
    // the shape, the text, the picture and the link
    expect(hidden()).toBe(4)
    for (const layout of ['org-chart', 'basic-pyramid', 'vertical-bullet-list'] as const) {
      act({ layout }, 'n1')
      expect(hidden(), layout).toBe(0)
      act({ layout: 'mind-map' }, 'n1')
      expect(hidden()).toBe(4)
    }
    // out of the collapsed branch by a text that brings its layout
    act({ outline: 'flowchart TD\nn1[Root] --> n2[A] --> n3[a1] --> n4[B]' }, 'n1')
    expect(group().diagram!.layout).toBe('flowchart-down')
    expect(hidden()).toBe(0)
  })

  it('a carried branch and a number of hidden nodes take no typing', () => {
    add('mind-map', 'Root\n  A\n    a1\n  B')
    const steps = editor.past.length
    const key = (init: Partial<KeyboardEvent>) =>
      diagramNode.key!(editor.selection[0]!, init as KeyboardEvent)
    editor.select([text('n2').id])
    for (const k of ['Delete', 'Backspace', 'Tab', 'x', 'X']) {
      expect(key({ key: 'Enter', altKey: true })).toBe(true)
      expect(key({ key: k, shiftKey: k === 'X' })).toBe(true)
      expect(branchTarget()).toBeNull()
    }
    expect(editor.past.length).toBe(steps)
    // a keyboard that types the full stop with Shift
    expect(key({ key: '.', code: 'Comma', altKey: true, shiftKey: true })).toBe(true)
    editor.select([text('more:n2').id])
    expect(key({ key: 'X', shiftKey: true })).toBe(true)
    expect(text('more:n2').text).toBe('+1')
  })

  it('Find and Replace pass over a collapsed branch', () => {
    add('mind-map', 'Root\n  A\n    one\n  one')
    expect(findMatches(editor.doc, 'one')).toHaveLength(2)
    act('collapse', 'n2')
    expect(findMatches(editor.doc, 'one').map((m) => m.id)).toEqual([text('n4').id])
    const doc = plain(editor.doc)
    expect(replaceAll(doc, 'one', 'two')).toBe(1)
    expect((doc.pages[0]!.elements[0] as GroupElement).children).toContainEqual(
      expect.objectContaining({ id: text('n3').id, text: 'one' }),
    )
  })

  it('Mermaid text sets the layout and what is left out is named', () => {
    const doc = createDocument({ width: 1000, height: 800 })
    const page = doc.pages[0]!.id
    const text = 'flowchart LR\nA([Go]) --> B{Good?}\nB -->|Yes| C\nB -->|No| A\nstyle A fill:#f00'
    const made = applyDesignOps(doc, [
      { op: 'addSmartArt', page, layout: 'mind-map', outline: text },
    ])
    if ('failure' in made) throw new Error(JSON.stringify(made.failure))
    expect(made.records[0]).toMatchObject({ leftOut: ['style A fill:#f00'] })
    const g = made.doc.pages[0]!.elements[0] as GroupElement
    expect(g.diagram!.layout).toBe('flowchart-right')
    expect(g.name).toBe('Flowchart, left to right')
    expect(summarize(g).diagram!.mermaid).toContain('-->|"No"| n1')
    const map = run(made.doc, [
      { op: 'editSmartArt', id: g.id, action: 'setOutline', text: 'mindmap\n  Root\n    Good?' },
    ]).pages[0]!.elements[0] as GroupElement
    expect(map.diagram!.layout).toBe('mind-map')
    expect(map.children.some((c) => c.type === 'line' && c.endCap === 'triangle')).toBe(false)
  })

  it('only nodes outside a branch can take it', () => {
    add('mind-map', 'Root\n  A\n    a1\n  B')
    expect(takers(group() as DiagramGroup, 'n2').map((t) => t.node)).toEqual(['n1', 'n4'])
    // the last child of its parent is there already
    expect(takers(group() as DiagramGroup, 'n4').map((t) => t.node)).toEqual(['n2', 'n3'])
    // the root goes with its diagram
    expect(takers(group() as DiagramGroup, 'n1')).toEqual([])
  })

  it('the arrow keys on a node move the diagram', () => {
    add('mind-map', 'Root\n  A')
    const { id } = text('n2')
    expect(moveTargets(editor.page, [id], id)).toEqual([group().id])
    expect(moveTargets(editor.page, ['x', id], 'x')).toEqual(['x', group().id])
    // Enter on the diagram goes to a node, never a line
    expect(firstChild(editor.page, [group().id])).toBe(text('n1').id)
  })

  it("the outline dialog's text is one step", () => {
    add('flowchart-down', FLOW)
    const [before, id] = [editor.past.length, text('n2').id]
    act({ outline: '(Start)\nWrite well\nGood? -> [No] Write well\n  Print\n(End)' }, 'n1')
    expect(editor.past.length).toBe(before + 1)
    expect(text('n2')).toMatchObject({ id, text: 'Write well' })
    expect(outlineText(group().diagram!)).toBe(
      '(Start)\nWrite well\nGood? -> [No] Write well\n  Print\n(End)',
    )
  })

  it('a flowchart survives a .glad save and open', () => {
    add('flowchart-down', FLOW)
    const file = serializeDoc(editor.doc)
    const g = parseGladOfficeFile(file).pages[0]!.elements[0] as GroupElement
    expect(g.diagram).toEqual(plain(group().diagram))
    expect(g.diagramParts).toEqual(plain(group().diagramParts))
    expect(g.children.map((c) => (c as LineElement).connector)).toEqual(
      plain(group().children).map((c) => (c as LineElement).connector),
    )
  })

  it('the design ops make and edit a flowchart', () => {
    const doc = createDocument({ width: 1000, height: 800 })
    const made = run(doc, [
      { op: 'addSmartArt', page: 0, layout: 'flowchart-right', outline: 'A\nB?\n  [Yes] C\nD' },
    ])
    const g = made.pages[0]!.elements[0] as GroupElement
    const id = g.id
    const edited = run(made, [
      { op: 'editSmartArt', id, action: 'link', node: 'n2', to: 'n1', text: 'No' },
      { op: 'editSmartArt', id, action: 'setKind', node: 'n4', kind: 'end' },
      { op: 'editSmartArt', id, action: 'setLabel', node: 'n3', text: 'OK' },
    ])
    const after = edited.pages[0]!.elements[0] as GroupElement
    expect(outlineText(after.diagram!)).toBe('A\nB? -> [No] A\n  [OK] C\n(D)')
  })

  it('a node added after a recolour takes the colour its branch has now', () => {
    const made = run(createDocument({ width: 1000, height: 800 }), [
      { op: 'addSmartArt', page: 0, layout: 'mind-map', outline: 'Root\n  A\n  B' },
      { op: 'recolorDesign', palette: ['#fbf7ef', '#1b4965', '#ca6702', '#62b6cb'] },
    ])
    const id = made.pages[0]!.elements[0]!.id
    const edited = run(made, [
      { op: 'editSmartArt', id, action: 'add', node: 'n2', child: true, text: 'a1' },
      { op: 'editSmartArt', id, action: 'add', node: 'n1', child: true, text: 'C' },
    ])
    const g = edited.pages[0]!.elements[0] as DiagramGroup
    const stroke = (said: string) => {
      const { id: node } = g.diagram.nodes.find((n) => n.text === said)!
      const box = g.children.find((c) => c.type === 'shape' && g.diagramParts![c.id] === node)
      return (box as ShapeElement).stroke!.toLowerCase()
    }
    expect(stroke('a1')).toBe(stroke('A'))
    expect([stroke('Root'), stroke('A'), stroke('B')]).toContain(stroke('C'))
  })

  it('the check finds no overflow in a mind map as it was made', () => {
    const outline =
      'Move to Lisbon\n  Flat\n    Budget 1,400 euros\n    Near a park\n    Viewings in March\n' +
      '  Papers\n    Tax number\n    Health card\n  Goodbye\n    Party in May\n    Sell the car'
    const made = run(createDocument({ width: 1920, height: 1080 }), [
      { op: 'addSmartArt', page: 0, layout: 'mind-map', outline, width: 1760, height: 960 },
    ])
    expect(checkDesign(made).warnings.filter((w) => /overflows/.test(JSON.stringify(w)))).toEqual(
      [],
    )
  })

  it('right-to-left texts have the direction of their letters', () => {
    const doc = createDocument({ width: 1000, height: 800 })
    const made = run(doc, [
      { op: 'addSmartArt', page: 0, layout: 'flowchart-down', outline: 'A\nבמלאי?\n  [כן] B' },
    ])
    const g = made.pages[0]!.elements[0] as GroupElement
    const rtl = (of: GroupElement) =>
      of.children.flatMap((c) => (c.type === 'text' && c.paragraphs?.[0]?.rtl ? [c.text] : []))
    expect(rtl(g).sort()).toEqual(['במלאי?', 'כן'].sort())
    const edited = run(made, [
      { op: 'editSmartArt', id: g.id, action: 'setText', node: 'n2', text: 'Good?' },
    ])
    expect(rtl(edited.pages[0]!.elements[0] as GroupElement)).toEqual(['כן'])
  })

  it('an agent’s diagram takes a font that draws its script', () => {
    const doc = createDocument({ width: 1000, height: 800 })
    const made = run(doc, [{ op: 'addSmartArt', page: 0, layout: 'mind-map', outline: '计划' }])
    const id = made.pages[0]!.elements[0]!.id
    const edited = run(made, [
      { op: 'editSmartArt', id, action: 'add', node: 'n1', child: true, text: '执行' },
    ])
    const fonts = (edited.pages[0]!.elements[0] as GroupElement).children.flatMap((c) =>
      c.type === 'text' ? [c.fontFamily] : [],
    )
    expect(fonts).toHaveLength(2)
    expect(fonts[0]).toMatch(/SC$/)
    expect(fonts[1]).toBe(fonts[0])
  })
})
