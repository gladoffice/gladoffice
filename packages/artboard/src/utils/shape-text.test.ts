// SPDX-License-Identifier: Apache-2.0
// Typing in a shape (docs/spec/editors/design-editing.md, PowerPoint and Canva habits).
import { describe, expect, it } from 'vitest'
import { applyDesignOps } from '../agent/design-ops'
import { editor } from '../store/editorStore.svelte'
import type { ArtboardDocument, GroupElement, Page, ShapeElement, TextElement } from '../types'
import { createDocument, createPage, createShape, createText } from './factory'
import { shapeTextBox, shapeTextOf, textInShape, wrapShapeText } from './shape-text'

const shape = () =>
  createShape({ id: 's', shapeId: 'rect', x: 40, y: 50, width: 200, height: 100, rotation: 30 })

describe('typing in a shape', () => {
  it('a shape gets a centred text box grouped with it, in its place', () => {
    const page: Page = { ...createPage(), elements: [createShape({ id: 'below' }), shape()] }
    const text = createText({ id: 't', text: '', align: 'center' })
    const id = wrapShapeText(page, 's', text)!
    expect(page.elements.map((e) => e.id)).toEqual(['below', id])
    const group = page.elements[1] as GroupElement
    expect(group).toMatchObject({
      type: 'group',
      x: 40,
      y: 50,
      width: 200,
      height: 100,
      rotation: 30,
    })
    expect(group.children[0]).toMatchObject({ id: 's', x: 0, y: 0, rotation: 0 })
    expect(group.children[1]).toMatchObject({ id: 't', x: 0, y: 0, width: 200, height: 100 })
    // not a shape: nothing happens
    expect(wrapShapeText(page, 't', text)).toBeNull()
  })

  it('a shape-and-text group is found from the group or the shape', () => {
    const page: Page = { ...createPage(), elements: [shape()] }
    expect(shapeTextOf(page, 's')).toBeNull()
    const id = wrapShapeText(page, 's', createText({ id: 't', text: 'Hi' }))!
    expect(shapeTextOf(page, id)?.id).toBe('t')
    expect(shapeTextOf(page, 's')?.id).toBe('t')
    // an ordinary group of a shape and a text the other way round is not one
    const other: Page = {
      ...createPage(),
      elements: [
        {
          ...(page.elements[0] as GroupElement),
          children: [...(page.elements[0] as GroupElement).children].reverse(),
        },
      ],
    }
    expect(shapeTextOf(other, id)).toBeNull()
  })
})

describe("a text in its shape's text rectangle", () => {
  /** a chevron and its text as a .pptx opens; `whole`: the text over the whole box */
  function deck(whole = false): ArtboardDocument {
    const doc = createDocument({ width: 1920, height: 1080 })
    const shape = createShape({
      id: 's',
      shapeId: 'prst:homePlate',
      ...{ x: 0, y: 0, width: 300, height: 150 },
      adjust: { adj: 50000 },
    })
    const text = createText({ id: 't', text: 'Pack', autoHeight: false })
    Object.assign(text, whole ? { x: 0, y: 0, width: 300, height: 150 } : shapeTextBox(shape, text))
    const group: GroupElement = {
      ...{ id: 'g', type: 'group', x: 100, y: 100, width: 300, height: 150, rotation: 0 },
      opacity: 1,
      children: [shape, text],
    }
    doc.pages[0]!.elements = [group]
    return doc
  }
  const parts = (doc: ArtboardDocument) => {
    const group = doc.pages[0]!.elements[0] as GroupElement
    return {
      group,
      shape: group.children[0] as ShapeElement,
      text: group.children[1] as TextElement,
    }
  }

  it("follows the shape's handle, size and preset in the same undo step", () => {
    editor.loadDoc(deck())
    expect(parts(editor.doc).text.width).toBe(262.5)
    editor.beginGesture()
    for (const adj of [60000, 80000, 100000])
      editor.updateElements(['s'], (el) => void ((el as ShapeElement).adjust = { adj }))
    editor.endGesture()
    expect(parts(editor.doc).text.width).toBe(225)
    editor.updateElements(['g'], (el) => {
      for (const e of [el, ...(el as GroupElement).children]) e.width = e.width * 2
    })
    // the tip stays as long as the shape is high: twice the box is more than twice the room
    expect(parts(editor.doc).text.width).toBe(525)
    editor.updateElements(['s'], (el) => void ((el as ShapeElement).shapeId = 'circle'))
    expect(textInShape(parts(editor.doc).group)).toBe(true)
    expect(editor.past).toHaveLength(3)
    for (let i = 0; i < 3; i++) editor.undo()
    expect(parts(editor.doc).text.width).toBe(262.5)
  })

  it("follows after a size with no room for a text, and its paragraphs' alignment", () => {
    editor.loadDoc(deck())
    const size = (px: number) =>
      editor.updateElements(['s'], (el) => void Object.assign(el, { width: px, height: px }))
    size(1)
    size(300)
    expect(textInShape(parts(editor.doc).group)).toBe(true)
    expect(parts(editor.doc).text.width).toBe(225)
    const align = (to: 'left' | 'center') =>
      editor.updateElements(['t'], (el) => {
        const text = el as TextElement
        text.wrap = false
        text.paragraphs = [{ align: to, runs: [{ text: 'Pack' }] }]
      })
    align('center')
    expect(parts(editor.doc).text).toMatchObject({ x: -37.5, width: 300 })
    align('left')
    expect(parts(editor.doc).text).toMatchObject({ x: 0, width: 225 })
  })

  it('a text put elsewhere, or over the whole box, stays there', () => {
    editor.loadDoc(deck(true))
    editor.updateElements(['s'], (el) => void ((el as ShapeElement).adjust = { adj: 100000 }))
    expect(parts(editor.doc).text).toMatchObject({ x: 0, width: 300 })
    // typed into a rectangle, which has no text rectangle of its own
    editor.updateElements(['s'], (el) => void ((el as ShapeElement).shapeId = 'rect'))
    editor.updateElements(['s'], (el) => void ((el as ShapeElement).shapeId = 'circle'))
    expect(parts(editor.doc).text).toMatchObject({ x: 0, width: 300 })
  })

  it("follows the assistant's and the CLI's ops; a box an op gives it is kept", () => {
    const run = (...ops: object[]) => {
      const out = applyDesignOps(deck(), ops)
      if ('failure' in out) throw new Error(out.failure.error)
      return out.doc
    }
    const adjust = { op: 'updateElement', id: 's', set: { adjust: { adj: 100000 } } }
    expect(parts(run(adjust)).text.width).toBe(225)
    expect(
      textInShape(parts(run({ op: 'updateElement', id: 'g', set: { width: 600 } })).group),
    ).toBe(true)
    const put = { op: 'updateElement', id: 't', set: { x: 10, width: 200 } }
    // in one op with an alignment too
    const both = { ...put, set: { ...put.set, align: 'right', wrap: false } }
    expect(parts(run(both)).text).toMatchObject({ x: 10, width: 200 })
    const own = run(adjust, put)
    expect(parts(own).text).toMatchObject({ x: 10, width: 200 })
    editor.loadDoc(deck())
    editor.replaceDocument(own, { settled: true })
    expect(parts(editor.doc).text).toMatchObject({ x: 10, width: 200 })
  })
})
