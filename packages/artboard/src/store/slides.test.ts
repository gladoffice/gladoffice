// SPDX-License-Identifier: Apache-2.0
// Copy and paste slides (docs/spec/editors.md, Slides rail).
import { describe, expect, it } from 'vitest'
import { editor } from './editorStore.svelte'
import { createDocument, createShape } from '../utils/factory'

describe('cut, copy and paste slides', () => {
  it('a copied slide pastes into a deck of another size, scaled, with new ids', () => {
    const wide = createDocument({ width: 1920, height: 1080 })
    const box = createShape({ x: 960, y: 540, width: 192, height: 108 })
    wide.pages[0]!.elements.push(box)
    editor.loadDoc(wide)
    editor.copyPage(0)

    editor.loadDoc(createDocument({ width: 960, height: 540 }))
    expect(editor.pastePages(0)).toBe(true)
    expect(editor.doc.pages).toHaveLength(2)
    expect(editor.pageIndex).toBe(1)
    const pasted = editor.doc.pages[1]!.elements[0]!
    expect(pasted.id).not.toBe(box.id)
    expect([pasted.x, pasted.y, pasted.width, pasted.height]).toEqual([480, 270, 96, 54])
    editor.undo()
    expect(editor.doc.pages).toHaveLength(1)
  })
})
