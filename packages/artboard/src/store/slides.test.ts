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

describe('paste options', () => {
  it('Paste uses the destination theme; keep source formatting keeps the slide as it was', () => {
    const source = createDocument({ width: 1920, height: 1080 })
    source.pages[0]!.background = '#ff0000'
    source.pages[0]!.elements.push(
      createShape({ id: 'theirs', master: true }),
      createShape({ id: 'content' }),
    )
    editor.loadDoc(source)
    editor.copyPage(0)

    const dest = createDocument({ width: 1920, height: 1080 })
    dest.pages[0]!.background = '#0000ff'
    dest.pages[0]!.elements.push(createShape({ id: 'ours', master: true, fill: '#00ff00' }))
    editor.loadDoc(dest)
    editor.pastePages(0)
    const themed = editor.doc.pages[1]!
    expect(themed.background).toBe('#0000ff')
    // the destination's master graphics below the slide's own content
    expect(themed.elements.map((e) => [!!e.master, e.type === 'shape' && e.fill])).toEqual([
      [true, '#00ff00'],
      [false, expect.anything()],
    ])
    expect(themed.elements[0]!.id).not.toBe('ours')
    editor.pastePages(0, 'source')
    const kept = editor.doc.pages[1]!
    expect(kept.background).toBe('#ff0000')
    // its own master graphics, not the destination's
    expect(kept.elements.filter((e) => e.master).map((e) => e.id)).not.toContain(
      themed.elements[0]!.id,
    )
    expect(kept.elements.filter((e) => e.master)).toHaveLength(1)
  })
})

describe('choosing several slides', () => {
  it('Shift extends, Ctrl/⌘ toggles, and the slide commands act on all of them', async () => {
    const { createPage } = await import('../utils/factory')
    const doc = createDocument({ width: 1920, height: 1080 })
    doc.pages.push(createPage(), createPage(), createPage())
    editor.loadDoc(doc)
    const ids = editor.doc.pages.map((p) => p.id)
    editor.setPageIndex(1)
    editor.choosePage(3, 'extend')
    expect(editor.chosenPages).toEqual([1, 2, 3])
    editor.choosePage(2, 'toggle')
    expect(editor.chosenPages).toEqual([1, 3])
    editor.duplicatePages()
    expect(editor.doc.pages).toHaveLength(6)
    editor.undo()
    editor.choosePage(1)
    editor.choosePage(3, 'toggle')
    editor.setPagesHidden(true)
    expect(editor.doc.pages.map((p) => !!p.hidden)).toEqual([false, true, false, true])
    editor.deletePages()
    expect(editor.doc.pages.map((p) => p.id)).toEqual([ids[0], ids[2]])
    editor.undo()
    expect(editor.doc.pages).toHaveLength(4)
    // never every slide
    editor.chooseAllPages()
    editor.deletePages()
    expect(editor.doc.pages).toHaveLength(4)
  })
})
