// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it } from 'vitest'
import { editor } from '../store/editorStore.svelte'
import { createDocument } from '../utils/factory'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import type { GroupElement, TextElement } from '../types'
import { canApplyAction, type DiagramAction } from '@gladoffice/diagram-core'
import { smartArt } from './smartart'
import { diagramOf } from './find'
import { editSmartArt } from './panel'

const group = () => editor.doc.pages[0]!.elements[0] as GroupElement
const texts = () => group().children.filter((c): c is TextElement => c.type === 'text')
const act = (action: DiagramAction) => editSmartArt(editor.selection[0]!, action)

beforeEach(() => {
  editor.loadDoc(createDocument({ width: 1000, height: 800 }))
  editor.addElements([smartArt('basic-process', 600, 300, 'Text')])
})

describe('SmartArt in the editor', () => {
  it('the node panel acts on the selected node in one undo step', () => {
    editor.select([texts()[0]!.id])
    act('addChild')
    expect(group().diagram!.nodes.map((n) => n.level)).toEqual([0, 1, 0, 0])
    // the new node's text box is selected, so the next action is on it
    expect(diagramOf(editor.page.elements, editor.selection[0]!)?.nodeId).toBe('n4')
    act('promote')
    expect(group().diagram!.nodes.map((n) => n.level)).toEqual([0, 0, 0, 0])
    act({ layout: 'basic-cycle' })
    expect(group().diagram!.layout).toBe('basic-cycle')
    expect(group().name).toBe('Basic Cycle')
    editor.undo()
    expect(group().diagram!.layout).toBe('basic-process')
    editor.undo()
    editor.undo()
    expect(group().diagram!.nodes).toHaveLength(3)
  })

  it('an action that cannot apply changes nothing', () => {
    editor.select([group().id])
    const d = group().diagram!
    expect(canApplyAction(d, 'n1', 'promote')).toBe(false)
    const steps = editor.past.length
    editor.select([texts()[0]!.id])
    act('promote')
    expect(editor.past.length).toBe(steps)
  })

  it('the node panel sets and removes a node picture, from the document only', () => {
    const png = 'data:image/png;base64,iVBORw0KGgo='
    editor.select([texts()[1]!.id])
    const steps = editor.past.length
    act({ picture: 'https://x.test/a.png' })
    expect(editor.past.length).toBe(steps)
    act({ picture: png })
    expect(group().diagram!.nodes[1]!.picture).toBe(png)
    expect(group().children.some((c) => c.type === 'image' && c.src === png)).toBe(true)
    act({ picture: null })
    expect(group().diagram!.nodes[1]!.picture).toBeUndefined()
    editor.undo()
    expect(group().diagram!.nodes[1]!.picture).toBe(png)
  })

  it('a diagram survives a .glad save and open', () => {
    editor.select([texts()[1]!.id])
    act('demote')
    const doc = parseGladOfficeFile(serializeDoc(editor.doc))
    const g = doc.pages[0]!.elements[0] as GroupElement
    expect(g.diagram).toEqual(group().diagram)
    expect(g.children.map((c) => c.id)).toEqual(group().children.map((c) => c.id))
  })

  it('Arabic typed into the first node turns the diagram round in the step of the typing', () => {
    const [first] = texts()
    const { x } = first!
    editor.startTextEdit(first!.id)
    editor.updateElements([first!.id], { text: 'خطة' })
    editor.stopTextEdit()
    expect(texts()[0]!.x).toBeGreaterThan(x)
    expect(texts()[0]!.paragraphs?.[0]?.rtl).toBe(true)
    editor.undo()
    expect(texts()[0]).toMatchObject({ x, text: 'Text' })
  })
})
