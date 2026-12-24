// SPDX-License-Identifier: Apache-2.0
// Format Background (docs/spec/editors.md, Format Background).
import { describe, expect, it } from 'vitest'
import { editor } from './editorStore.svelte'
import { createDocument, createPage, createShape } from '../utils/factory'

const PNG = 'data:image/png;base64,iVBORw0KGgo='

describe('format background', () => {
  it('a picture, hidden background graphics, apply to all and reset, each one undo step', () => {
    const doc = createDocument({ width: 1920, height: 1080 })
    doc.pages.push(createPage())
    for (const page of doc.pages) {
      page.elements.push(createShape({ master: true, locked: true }), createShape({}))
    }
    editor.loadDoc(doc)

    editor.setPageBackgroundImage({ src: PNG, mode: 'tile', tile: { width: 40, height: 30 } })
    editor.setBackgroundGraphicsHidden(true)
    expect(editor.doc.pages[0]!.elements.map((e) => !!e.hidden)).toEqual([true, false])

    editor.applyBackgroundToAll()
    const second = editor.doc.pages[1]!
    expect(second.backgroundImage).toEqual({
      src: PNG,
      mode: 'tile',
      tile: { width: 40, height: 30 },
    })
    expect(second.elements.map((e) => !!e.hidden)).toEqual([true, false])
    editor.undo()
    expect(editor.doc.pages[1]!.backgroundImage).toBeUndefined()
    // the one page an undo changed is shown
    expect(editor.pageIndex).toBe(1)
    editor.setPageIndex(0)

    editor.setPageBackground('#123456')
    editor.resetPageBackground()
    const first = editor.doc.pages[0]!
    expect(first.background).toBe('#ffffff')
    expect(first.backgroundImage).toBeUndefined()
    expect(first.elements.some((e) => e.hidden)).toBe(false)
  })
})
