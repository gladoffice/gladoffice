// SPDX-License-Identifier: Apache-2.0
// Slide Master view (docs/spec/editors.md, Slide Master view).
import { describe, expect, it } from 'vitest'
import { layoutElements, layoutsOf } from '../layouts/layouts'
import type { CanvasElement, TextElement } from '../types'
import { createDocument, createPage, createShape } from '../utils/factory'
import { layoutOfPage, mastersOf, propagateMasters } from './masters'

function deck() {
  const doc = createDocument({ width: 1920, height: 1080, name: 'Deck' })
  doc.kind = 'deck'
  const layout = layoutsOf(doc).find((l) => l.id === 'title-content')!
  doc.pages = [0, 1].map(() => {
    const page = createPage()
    page.layout = layout.id
    page.elements = layoutElements(layout)
    ;(page.elements[0] as TextElement).text = 'Kept title'
    return page
  })
  doc.masters = mastersOf(doc)
  return doc
}

describe('closing master view moves placeholders and replaces background graphics on the slides', () => {
  it('a deck gets a master and a page per layout, with prompts', () => {
    const doc = deck()
    expect(doc.masters!.map((m) => m.kind)).toEqual([
      'master',
      ...layoutsOf(doc).map(() => 'layout'),
    ])
    const tc = doc.masters!.find((m) => m.layout === 'title-content')!
    expect((tc.page.elements[0] as TextElement).text).toBe('Click to add title')
    expect(layoutOfPage(tc)).toEqual(layoutsOf(doc).find((l) => l.id === 'title-content'))
  })

  it('a moved title, a logo on the master and a new background reach the slides', () => {
    const doc = deck()
    const before = structuredClone(doc.masters!)
    const master = doc.masters!.find((m) => m.kind === 'master')!
    master.page.elements.push(createShape({ id: 'logo', x: 1700, y: 20, width: 100, height: 100 }))
    master.page.background = '#003366'
    const tc = doc.masters!.find((m) => m.layout === 'title-content')!
    const title = tc.page.elements.find((e) => (e as TextElement).placeholder === 'title')!
    title.y = 500
    // one slide hid its background graphics before
    doc.pages[1]!.elements.unshift({ ...createShape({}), master: true, hidden: true, locked: true })

    propagateMasters(doc, before)
    for (const page of doc.pages) {
      expect(page.background).toBe('#003366')
      const logo = page.elements.filter((e) => e.master)
      expect(logo).toHaveLength(1)
      expect(logo[0]).toMatchObject({ x: 1700, locked: true, master: true })
      expect(logo[0]!.id).not.toBe('logo')
      const t = page.elements.find((e) => (e as TextElement).placeholder === 'title') as TextElement
      expect(t).toMatchObject({ y: 500, text: 'Kept title' })
    }
    expect(doc.pages[0]!.elements[0]!.hidden).toBeUndefined()
    expect(doc.pages[1]!.elements[0]!.hidden).toBe(true)
    expect(doc.layouts!.find((l) => l.id === 'title-content')!.placeholders[0]!.y).toBe(500)
  })

  it("the master title's font and colour reach every layout and slide, but not a slide's own", () => {
    const doc = deck()
    const title = (els: CanvasElement[]) =>
      els.find((e) => (e as TextElement).placeholder === 'title') as TextElement
    // a run with the inherited colour spelled out (as PowerPoint files bring it)
    const first = title(doc.pages[0]!.elements)
    first.paragraphs = [
      { runs: [{ text: first.text, color: first.color }] },
    ] as TextElement['paragraphs']
    // the second slide's title has a colour of its own
    title(doc.pages[1]!.elements).color = '#00aa00'
    const before = structuredClone(doc.masters!)
    const master = doc.masters!.find((m) => m.kind === 'master')!
    const mt = title(master.page.elements)
    mt.fontFamily = 'Georgia'
    mt.color = '#c00000'

    propagateMasters(doc, before)
    for (const lp of doc.masters!.filter((m) => m.kind === 'layout')) {
      const t = title(lp.page.elements)
      if (t) expect(t).toMatchObject({ fontFamily: 'Georgia', color: '#c00000' })
    }
    const t0 = title(doc.pages[0]!.elements)
    expect(t0).toMatchObject({ fontFamily: 'Georgia', color: '#c00000' })
    expect(t0.paragraphs![0]!.runs[0]!.color).toBe('#c00000')
    expect(title(doc.pages[1]!.elements)).toMatchObject({ fontFamily: 'Georgia', color: '#00aa00' })
  })

  it('nothing changed: slides stay exactly as they were', () => {
    const doc = deck()
    doc.pages[0]!.elements.unshift({
      ...createShape({ id: 'own-copy' }),
      master: true,
      locked: true,
    })
    doc.pages[0]!.background = '#123456'
    const was = structuredClone(doc.pages)
    propagateMasters(doc, structuredClone(doc.masters!))
    expect(doc.pages).toEqual(was)
  })
})

describe('the Slide Master view in the editor', () => {
  it('opens on the masters, saves the slides, and closes as one undo step', async () => {
    const { editor } = await import('../store/editorStore.svelte')
    const { parseGladOfficeFile, serializeDoc } = await import('../export/gladoffice-file')
    const doc = deck()
    delete doc.masters
    editor.loadDoc(doc)
    editor.enterMasterView()
    expect(editor.doc.pages.map((p) => p.name)).toContain('Title and Content')
    // saving in the view writes the slides
    expect(editor.documentNow.pages).toHaveLength(2)

    const index = editor.doc.pages.findIndex((p) => p.name === 'Title and Content')
    editor.setPageIndex(index)
    const title = editor.page.elements.find((e) => (e as TextElement).placeholder === 'title')!
    editor.updateElements([title.id], { y: 640 })
    editor.closeMasterView()
    expect(editor.doc.pages).toHaveLength(2)
    expect(editor.doc.pages[0]!.elements[0]).toMatchObject({ y: 640, text: 'Kept title' })
    expect(editor.doc.masters).toHaveLength(8)
    // the masters survive a save and a reload
    expect(parseGladOfficeFile(serializeDoc(editor.doc)).masters).toHaveLength(8)
    editor.undo()
    expect(editor.doc.pages[0]!.elements[0]!.y).not.toBe(640)
    expect(editor.doc.masters).toBeUndefined()
  })

  it('slide master view refuses to add, delete, duplicate or move pages', async () => {
    const { editor } = await import('../store/editorStore.svelte')
    editor.loadDoc(deck())
    editor.enterMasterView()
    const ids = editor.doc.pages.map((p) => p.id)
    editor.setPageIndex(1)
    editor.addPage(0)
    editor.insertPages([createPage()], 0)
    editor.deletePage(1)
    editor.deletePages([1, 2])
    editor.duplicatePage(1)
    editor.duplicatePages([1])
    editor.movePage(1, 3)
    editor.moveSection('none', 1)
    expect(editor.doc.pages.map((p) => p.id)).toEqual(ids)
    expect(editor.past).toHaveLength(0)
    editor.closeMasterView()
    expect(editor.doc.pages).toHaveLength(2)
  })

  it('closing master view matches master pages by id, not by position', async () => {
    const { editor } = await import('../store/editorStore.svelte')
    const doc = deck()
    editor.loadDoc(doc)
    editor.enterMasterView()
    const names = editor.doc.pages.map((p) => p.name)
    editor.mapDocument((d) => void d.pages.reverse())
    editor.closeMasterView()
    expect(editor.doc.masters!.map((m) => m.name)).toEqual(names)
    expect(editor.doc.masters).toEqual(doc.masters)
  })

  it('a font setting changed in master view stays when it closes', async () => {
    // Codex r12 P2: only a page or master edit counted, and the deck went back as it was
    const { editor } = await import('../store/editorStore.svelte')
    const { setFontEmbedSetting } = await import('../fonts/embedding')
    editor.loadDoc(deck())
    editor.enterMasterView()
    setFontEmbedSetting(editor, { embed: false, scope: 'slices', families: ['Lora'] })
    const kept = editor.documentNow.fonts
    editor.closeMasterView()
    expect(editor.doc.fonts).toEqual(kept)
    expect(editor.dirty).toBe(true)
    // and opening and closing it with no change leaves the deck as it was
    const before = editor.doc
    editor.enterMasterView()
    editor.closeMasterView()
    expect(editor.doc).toBe(before)
  })

  it('a font setting saved in master view stays saved when it closes', async () => {
    // Codex r13 P3: closing counted the setting a second time
    const { editor } = await import('../store/editorStore.svelte')
    const { setFontEmbedSetting } = await import('../fonts/embedding')
    editor.loadDoc(deck())
    let changes = 0
    editor.onChange = () => (changes += 1)
    editor.enterMasterView()
    setFontEmbedSetting(editor, { embed: false, scope: 'slices', families: ['Lora'] })
    expect(changes).toBe(1)
    editor.markSaved()
    editor.closeMasterView()
    expect(editor.dirty).toBe(false)
    expect(changes).toBe(1)
    editor.onChange = null
  })
})
