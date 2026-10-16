// SPDX-License-Identifier: Apache-2.0
// Copy and paste slides (docs/spec/editors.md, Slides rail).
import { describe, expect, it } from 'vitest'
import { editor } from './editorStore.svelte'
import { createDocument, createLine, createPage, createShape } from '../utils/factory'
import type { LineElement, SlideLayout } from '../types'
import { sectionRanges } from '../sections/sections'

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

  it('a slide pasted from another deck keeps no layout of this deck that only shares its id', () => {
    // imported decks name their layouts by part path, so unrelated decks share ids
    const layout = (id: string, name: string): SlideLayout => ({ id, name, placeholders: [] })
    const one = 'ppt/slideLayouts/slideLayout1.xml'
    const two = 'ppt/slideLayouts/slideLayout2.xml'
    const source = createDocument({ width: 1920, height: 1080 })
    source.layouts = [layout(one, 'Title and Content'), layout(two, 'Section Header')]
    source.pages = [createPage(), createPage()]
    source.pages[0]!.layout = one
    source.pages[1]!.layout = two
    editor.loadDoc(source)
    editor.chooseAllPages()
    editor.copyPage()
    // in its own deck a pasted slide stays on its layout
    editor.pastePages(1)
    expect(editor.doc.pages.map((p) => p.layout)).toEqual([one, two, one, two])

    const dest = createDocument({ width: 1920, height: 1080 })
    dest.layouts = [layout(one, 'Title Slide'), layout(two, 'Title and Content')]
    editor.loadDoc(dest)
    // Paste: the destination's layout of the same name, else none
    editor.pastePages(0)
    expect(editor.doc.pages.slice(1).map((p) => p.layout)).toEqual([two, undefined])
    // Keep Source Formatting: no destination layout is the source's
    editor.pastePages(0, 'source')
    expect(editor.doc.pages.slice(1, 3).map((p) => p.layout)).toEqual([undefined, undefined])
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

describe('connectors on copied slides', () => {
  it('a duplicated or pasted slide keeps its connectors glued to the copied shapes', () => {
    const doc = createDocument({ width: 1920, height: 1080 })
    const a = createShape({ id: 'a', x: 100, y: 100, width: 100, height: 100 })
    const b = createShape({ id: 'b', x: 500, y: 100, width: 100, height: 100 })
    const line = createLine({
      id: 'c',
      connector: { kind: 'straight', start: { id: 'a', site: 3 }, end: { id: 'b', site: 1 } },
    })
    doc.pages[0]!.elements = [a, b, line]
    editor.loadDoc(doc)
    const glued = (page: number) => {
      const els = editor.doc.pages[page]!.elements
      const c = els.find((e) => e.type === 'line') as LineElement
      return [c.connector?.start?.id, c.connector?.end?.id]
    }
    const shapes = (page: number) =>
      editor.doc.pages[page]!.elements.filter((e) => e.type === 'shape').map((e) => e.id)
    editor.duplicatePages([0])
    editor.duplicatePage(0)
    editor.copyPage(0)
    editor.pastePages(2, 'source')
    for (const page of [1, 2, 3]) {
      expect(shapes(page)).not.toEqual(['a', 'b'])
      expect(glued(page)).toEqual(shapes(page))
    }
  })
})

describe('sections follow deleted and moved slides', () => {
  function sectioned() {
    const doc = createDocument({ width: 1920, height: 1080 })
    doc.pages = [createPage(), createPage(), createPage(), createPage(), createPage()]
    doc.sections = [
      { id: 'a', name: 'Intro', start: doc.pages[0]!.id },
      { id: 'b', name: 'Results', start: doc.pages[2]!.id },
      { id: 'c', name: 'Close', start: doc.pages[4]!.id },
    ]
    editor.loadDoc(doc)
    return doc.pages.map((p) => p.id)
  }
  const ranges = () =>
    sectionRanges(editor.doc).map((r) => [
      r.section.name,
      r.pages.map((i) => editor.doc.pages[i]!.id),
    ])

  it("deleting a section's first slide keeps the section and its other slides", () => {
    const ids = sectioned()
    editor.deletePages([2])
    expect(ranges()).toEqual([
      ['Intro', [ids[0], ids[1]]],
      ['Results', [ids[3]]],
      ['Close', [ids[4]]],
    ])
    editor.deletePage(2)
    // a section left without slides goes
    expect(ranges()).toEqual([
      ['Intro', [ids[0], ids[1]]],
      ['Close', [ids[4]]],
    ])
    expect(editor.doc.sections!.map((s) => s.id)).toEqual(['a', 'c'])
  })

  it("moving a section's first slide out keeps the section on its other slides", () => {
    const ids = sectioned()
    // Results' first slide moves into Intro
    editor.movePage(2, 1)
    expect(ranges()).toEqual([
      ['Intro', [ids[0], ids[2], ids[1]]],
      ['Results', [ids[3]]],
      ['Close', [ids[4]]],
    ])
  })
})
