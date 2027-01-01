// SPDX-License-Identifier: Apache-2.0
// Copy and paste slides (docs/spec/editors.md, Slides rail).
import { describe, expect, it } from 'vitest'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { scaleTextFrom } from '../text/runs'
import { editor } from './editorStore.svelte'
import { createDocument, createLine, createPage, createShape, createText } from '../utils/factory'
import type { CanvasElement, LineElement, Page, SlideLayout } from '../types'
import { layoutsOf } from '../layouts/layouts'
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

  it('a 4:3 slide pastes into a 16:9 deck as one piece, centred', () => {
    const narrow = createDocument({ width: 1440, height: 1080 })
    narrow.pages[0]!.elements.push(
      createShape({ x: 40, y: 900, width: 300, height: 100 }),
      createShape({ x: 340, y: 900, width: 100, height: 100 }),
    )
    editor.loadDoc(narrow)
    editor.copyPage(0)
    editor.loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' })
    editor.pastePages(0)
    expect(editor.doc.pages[1]!.elements.map((e) => [e.x, e.y, e.width])).toEqual([
      [280, 900, 300],
      [580, 900, 100],
    ])
  })
})

it('links between copied pages follow the copied targets', () => {
  const doc = createDocument({ width: 800, height: 600 })
  const target = createPage()
  target.elements.push(createShape({ id: 'box' }))
  doc.pages.push(target)
  doc.pages[0]!.elements.push(createText({ link: { page: target.id, element: 'box' } }))
  editor.loadDoc(doc)
  editor.chooseAllPages()
  editor.copyPage()
  editor.loadDoc(createDocument({ width: 800, height: 600 }))
  editor.pastePages(0, 'source')
  const check = (i: number) => {
    const next = editor.doc.pages[i + 1]!
    expect(editor.doc.pages[i]!.elements[0]!.link).toEqual({
      page: next.id,
      element: next.elements[0]!.id,
    })
  }
  check(1)
  editor.duplicatePages([1, 2])
  editor.deletePages([1, 2])
  check(1)
})

describe('a slide cut and pasted in its deck is the same slide', () => {
  /** three slides: the first links to a box on the second, which is commented on */
  const deck = () => {
    const doc = createDocument({ width: 800, height: 600 })
    doc.pages = ['a', 'b', 'c'].map((id) => ({ ...createPage(), id }))
    doc.pages[0]!.elements.push(createText({ link: { page: 'b', element: 'box' } }))
    doc.pages[1]!.elements.push(createShape({ id: 'box' }), createText({ link: { page: 'c' } }))
    doc.pages[1]!.comments = [
      { id: 'said', x: 1, y: 1, text: 'Why?', author: 'A', at: '2027-01-01T10:00:00Z' },
      { id: 'reply', parent: 'said', x: 1, y: 1, text: 'So', author: 'B', at: '2027-01-01' },
    ]
    return doc
  }
  const ids = () => editor.doc.pages.map((p) => p.id)
  const fresh = expect.stringMatching(/.{10}/)
  const cut = (i: number) => {
    editor.copyPage(i)
    editor.deletePage(i)
  }

  it.each(['theme', 'source'] as const)('with its ids, links and comments (%s)', (mode) => {
    const doc = deck()
    editor.loadDoc(doc)
    cut(1)
    editor.pastePages(1, mode)
    expect(ids()).toEqual(['a', 'c', 'b'])
    expect(editor.page.elements).toEqual(doc.pages[1]!.elements)
    expect(editor.page.comments).toEqual(doc.pages[1]!.comments)
    editor.undo()
    expect(ids()).toEqual(['a', 'c'])
    editor.undo()
    expect(ids()).toEqual(['a', 'b', 'c'])
    editor.redo()
    editor.redo()
    expect(ids()).toEqual(['a', 'c', 'b'])
  })

  it('pasted again, or copied, it is a new slide', () => {
    editor.loadDoc(deck())
    cut(1)
    editor.pastePages(1)
    editor.pastePages(2)
    expect(ids()).toEqual(['a', 'c', 'b', fresh])
    expect(editor.page.elements[0]!.id).not.toBe('box')
    expect(editor.page.comments![0]!.id).not.toBe('said')
    editor.undo()
    editor.redo()
    expect(ids()).toEqual(['a', 'c', 'b', fresh])

    editor.loadDoc(deck())
    editor.copyPage(1)
    editor.pastePages(1)
    expect(ids()).toEqual(['a', 'b', fresh, 'c'])
    // Undo of the cut has brought the slide back
    editor.loadDoc(deck())
    cut(1)
    editor.undo()
    editor.pastePages(2)
    expect(ids()).toEqual(['a', 'b', 'c', fresh])
  })

  it('links between slides cut together stay', () => {
    const doc = deck()
    editor.loadDoc(doc)
    editor.setPageIndex(0)
    editor.choosePage(1, 'extend')
    editor.copyPage()
    editor.deletePages()
    editor.pastePages(0)
    expect(ids()).toEqual(['c', 'a', 'b'])
    expect(editor.doc.pages[1]!.elements).toEqual(doc.pages[0]!.elements)
  })

  it('in another deck it is a new slide', () => {
    editor.loadDoc(deck())
    cut(1)
    editor.loadDoc(createDocument({ width: 800, height: 600 }))
    editor.pastePages(0)
    expect(ids()).toEqual([fresh, fresh])
    expect(editor.page.elements[0]!.id).not.toBe('box')
  })

  it('also after its .glad file is saved without it and opened again', () => {
    editor.loadDoc(deck())
    cut(1)
    editor.loadDoc(parseGladOfficeFile(serializeDoc(editor.documentNow)))
    editor.pastePages(0)
    const { pages } = parseGladOfficeFile(serializeDoc(editor.documentNow))
    expect(pages.map((p) => p.id)).toEqual(['a', 'b', 'c'])
    expect(pages[0]!.elements[0]!.link).toEqual({ page: 'b', element: pages[1]!.elements[0]!.id })
  })
})

it('a connector pasted with a shape follows the pasted shape', () => {
  const doc = createDocument({ width: 800, height: 600 })
  doc.pages[0]!.elements.push(
    createShape({ id: 'box' }),
    createLine({ id: 'line', connector: { kind: 'straight', start: { id: 'box', site: 3 } } }),
  )
  editor.loadDoc(doc)
  editor.select(['box', 'line'])
  editor.copySelection()
  editor.loadDoc(createDocument({ width: 800, height: 600 }))
  editor.paste()
  const [box, line] = editor.page.elements
  expect((line as LineElement).connector?.start?.id).toBe(box!.id)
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
    // a slide that hides its graphics goes on so, also one from before the page's mark
    source.pages[0]!.elements[0]!.hidden = true
    editor.loadDoc(source)
    editor.copyPage(0)
    editor.loadDoc(dest)
    editor.pastePages(0)
    expect(editor.doc.pages[1]!.elements.map((e) => !!e.hidden)).toEqual([true, false])
    delete source.pages[0]!.elements[0]!.hidden
    editor.loadDoc(source)
    editor.copyPage(0)
    editor.loadDoc(dest)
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

describe('background graphics of a new or relaid slide', () => {
  /** a deck as a .pptx imports: a master with a red logo, a date box and a title; a Title
   * Slide layout that adds a green bar; a Blank layout that adds nothing */
  const deck = () => {
    const doc = createDocument({ width: 1920, height: 1080 })
    doc.kind = 'deck'
    const title = { role: 'title' as const, x: 100, y: 100, width: 1720, height: 200, fontSize: 88 }
    doc.layouts = [
      { id: 'title', name: 'Title Slide', placeholders: [title] },
      { id: 'blank', name: 'Blank', placeholders: [] },
    ]
    const box = () => createText({ text: 'Click to edit', placeholder: 'title', ...title })
    const page = (elements: CanvasElement[]) => ({ ...createPage('#ffffff'), elements })
    doc.masters = [
      {
        id: 'm',
        name: 'Slide Master',
        kind: 'master',
        page: page([
          createShape({ fill: '#ff0000', name: 'Logo' }),
          createText({ text: '1/1/26', field: 'date', y: 1000 }),
          box(),
        ]),
      },
      {
        id: 'l1',
        name: 'Title Slide',
        kind: 'layout',
        layout: 'title',
        page: page([box(), createShape({ fill: '#00ff00', name: 'Bar' })]),
      },
      { id: 'l2', name: 'Blank', kind: 'layout', layout: 'blank', page: page([]) },
    ]
    return doc
  }
  const graphics = () =>
    editor.page.elements
      .filter((e) => e.master)
      .map((e) => [e.type === 'shape' && e.fill, !!e.locked, !!e.hidden])

  it('New Slide gives the slide the master and layout graphics, not the date box', () => {
    editor.loadDoc(deck())
    editor.addPage(0, editor.doc.layouts![0])
    expect(graphics()).toEqual([
      ['#ff0000', true, false],
      ['#00ff00', true, false],
    ])
    // below the layout's placeholders
    expect(editor.page.elements.map((e) => !!e.master)).toEqual([true, true, false])
  })

  it('a new slide on a dark ground has light text where its layout names no colour', () => {
    const colours = (background: string) => {
      const doc = createDocument({ width: 1920, height: 1080 })
      doc.kind = 'deck'
      doc.pages[0]!.background = background
      editor.loadDoc(doc)
      editor.addPage(0, layoutsOf(editor.doc)[0])
      return editor.page.elements.map((e) => e.type === 'text' && e.color)
    }
    expect(colours('#101828')).toEqual(['#ffffff', '#ffffff'])
    expect(colours('#fdf6e3')).toEqual(['#1f232d', '#1f232d'])
  })

  it('New Slide has the background and text area its layout inherits, unless its slide has a colour of its own', () => {
    const doc = deck()
    const ground = { type: 'linear' as const, angle: 180, stops: [{ color: '#fff', offset: 0 }] }
    const insets = { l: 14, t: 7, r: 14, b: 7 }
    for (const m of doc.masters!) {
      m.page.background = ground
      for (const el of m.page.elements)
        if (el.type === 'text') Object.assign(el, { insets, verticalAlign: 'middle' })
    }
    doc.pages[0]!.layout = 'title'
    doc.pages[0]!.background = ground
    editor.loadDoc(doc)
    editor.addPage(0, editor.doc.layouts![0])
    expect(editor.page.background).toEqual(ground)
    expect(editor.page.elements.at(-1)).toMatchObject({ insets, verticalAlign: 'middle' })
    const [first, ...rest] = doc.pages
    editor.loadDoc({ ...doc, pages: [{ ...first!, background: '#101828' }, ...rest] })
    editor.addPage(0, editor.doc.layouts![0])
    expect(editor.page.background).toBe('#101828')
    // the colour under a picture is only what shows until it loads
    const backgroundImage = { src: 'data:image/png;base64,AA==' }
    const pictured = { ...first!, background: '#ffffff', backgroundImage } as Page
    editor.loadDoc({ ...doc, pages: [pictured, ...rest] })
    editor.addPage(0, editor.doc.layouts![0])
    expect(editor.page.background).toEqual(ground)
    expect(editor.page.backgroundImage).toBeUndefined()
  })

  it('New Slide copies the graphics a slide on that layout already has', () => {
    const doc = deck()
    doc.pages[0]!.layout = 'title'
    doc.pages[0]!.elements = [createShape({ fill: '#0000ff', master: true, locked: true })]
    editor.loadDoc(doc)
    editor.addPage(0, editor.doc.layouts![0])
    expect(graphics()).toEqual([['#0000ff', true, false]])
    expect(editor.page.elements[0]!.id).not.toBe(doc.pages[0]!.elements[0]!.id)
  })

  it('New Slide ignores a slide on that layout that shows no background graphics', () => {
    // a slide that hides them (showMasterSp="0") imports with none
    const doc = deck()
    doc.pages[0]!.layout = 'title'
    editor.loadDoc(doc)
    editor.addPage(0, editor.doc.layouts![0])
    expect(graphics()).toEqual([
      ['#ff0000', true, false],
      ['#00ff00', true, false],
    ])
  })

  it('Paste gives a slide the graphics of the layout it lands on', () => {
    const other = createDocument({ width: 1920, height: 1080 })
    other.layouts = [{ id: 'theirs', name: 'Title Slide', placeholders: [] }]
    other.pages[0]!.layout = 'theirs'
    other.pages[0]!.elements = [createShape({ fill: '#0000ff', master: true }), createShape()]
    editor.loadDoc(other)
    editor.copyPage(0)
    const doc = deck()
    doc.pages[0]!.layout = 'blank'
    editor.loadDoc(doc)
    editor.pastePages(0)
    expect(editor.page.layout).toBe('title')
    expect(graphics()).toEqual([
      ['#ff0000', true, false],
      ['#00ff00', true, false],
    ])
  })

  it('Change Layout and Reset undo in one step and leave unmarked glad text on Change Layout alone', () => {
    const doc = deck()
    const title = createText({ text: 'Words', placeholder: 'title', fontSize: 64 })
    doc.pages[0]!.elements = [title]
    const open = () => editor.loadDoc(parseGladOfficeFile(serializeDoc(doc)))
    const change = () => editor.applyPageLayout(editor.doc.layouts![0]!)
    const size = () => editor.page.elements.find((e) => e.id === title.id)
    open()
    change()
    expect(size()).toMatchObject({ fontSize: 64 })
    title.paragraphs = [{ inherited: { fontSize: 64 }, runs: [{ text: 'Words' }] }]
    open()
    change()
    expect(size()).toMatchObject({ fontSize: 88 })
    editor.undo()
    expect(size()).toMatchObject({ fontSize: 64 })
    scaleTextFrom(title, title, 1.5, 2)
    open()
    change()
    expect(size()).toMatchObject({ fontSize: 96 })
    doc.pages[0]!.layout = 'title'
    open()
    editor.resetSlide()
    expect(size()).toMatchObject({ fontSize: 88, paragraphs: [{ inherited: { fontSize: 88 } }] })
    editor.undo()
    expect(size()).toMatchObject({ fontSize: 96 })
  })

  it('Change Layout gives the slide the new layout graphics, hidden ones staying hidden', () => {
    editor.loadDoc(deck())
    editor.addPage(0, editor.doc.layouts![0])
    editor.applyPageLayout(editor.doc.layouts![1]!)
    expect(graphics()).toEqual([['#ff0000', true, false]])
    editor.applyPageLayout(editor.doc.layouts![0]!)
    editor.setBackgroundGraphicsHidden(true)
    editor.applyPageLayout(editor.doc.layouts![1]!)
    expect(graphics()).toEqual([['#ff0000', true, true]])
  })
})
