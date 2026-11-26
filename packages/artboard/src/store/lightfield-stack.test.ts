// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { createLightField } from '../lightfield/insert'
import { createDocument, createShape, createText } from '../utils/factory'
import { editor } from './editorStore.svelte'

it('a new, pasted or duplicated light field goes to the bottom of the page and other elements to the top', () => {
  const doc = createDocument({ width: 800, height: 600 })
  const title = createText({ text: 'Title' })
  doc.pages[0]!.elements = [title]
  editor.loadDoc(doc)
  const a = createLightField(doc)
  const b = createLightField(doc)
  const shape = createShape()
  const ids = () => editor.page.elements.map((el) => el.id)
  editor.addElements([shape, a, b])
  expect(ids()).toEqual([a.id, b.id, title.id, shape.id])
  editor.select([a.id, shape.id])
  editor.copySelection()
  for (const add of [() => editor.paste(), () => editor.duplicateSelection()]) {
    const before = ids()
    add()
    const placed = editor.page.elements.filter((el) => editor.selection.includes(el.id))
    expect(placed.map((el) => el.type)).toEqual(['lightfield', 'shape'])
    expect(ids()).toEqual([placed[0]!.id, ...before, placed[1]!.id])
  }
})
