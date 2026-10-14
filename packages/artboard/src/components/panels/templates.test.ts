// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Templates inside the editor (docs/spec/editors.md, Design: Templates).
import { afterEach, expect, it } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { Template } from '../../types'
import { createDocument, createPage, createShape, createText } from '../../utils/factory'
import { finishDialog, overlays } from '../overlays.svelte'
import { chooseAndApply } from './templates'
import { parseGladOfficeFile, serializeDoc } from '../../export/gladoffice-file'

afterEach(() => {
  overlays.toast = null
})

const template = (category: string): Template => ({
  id: category,
  name: category,
  category,
  tags: [],
  width: 1080,
  height: 1080,
  palette: [],
  pages: [createPage()],
})

it('replacing the whole design keeps a deck in Slides and a design out of it', async () => {
  // an empty deck takes the template as a whole
  editor.loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' })
  await chooseAndApply(template('instagram-post'))
  expect(editor.doc.kind).toBe('deck')
  expect(editor.doc.width).toBe(1080)

  editor.loadDoc({ ...createDocument({ width: 1080, height: 1080 }), kind: 'design' })
  await chooseAndApply(template('presentation'))
  expect(editor.doc.kind).toBe('design')
  // within Design, a website template makes a website
  await chooseAndApply(template('website'))
  expect(editor.doc.kind).toBe('site')
})

it('templates in master view preserve slide dimensions and the previous undo step', async () => {
  for (const mode of ['design', 'add', 'page']) {
    const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
    doc.pages[0]!.elements = [createShape({ id: 'slide-shape', x: 1700 })]
    editor.loadDoc(doc)
    editor.enterMasterView()
    const element = editor.page.elements[0]!
    const x = element.x
    editor.updateElements([element.id], { x: x + 123 })
    const before = editor.doc
    const applying = chooseAndApply(template('instagram-post'))
    finishDialog(mode)
    await applying
    const saved = parseGladOfficeFile(serializeDoc(editor.documentNow))
    expect(saved.width).toBe(1920)
    expect(saved.pages[0]!.elements[0]!.x).toBe(1700)
    expect(editor.doc).toBe(before)
    expect(overlays.toast).toBeNull()
    editor.undo()
    expect(editor.page.elements[0]!.x).toBe(x)
    editor.closeMasterView()
  }
})

// Keeping content (docs/spec/template-semantics.md)
const presentation = (): Template => ({
  ...template('presentation'),
  width: 1920,
  height: 1080,
  pages: [
    {
      ...createPage('#0b3d2e'),
      elements: [
        createText({ role: 'title', text: 'Sample title', x: 100, y: 100, fontSize: 80 }),
        createText({ role: 'body', text: 'Sample body', x: 100, y: 300, fontSize: 40 }),
      ],
    },
  ],
})

function deckWithContent() {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages[0]!.elements = [
    createText({ text: 'My title', placeholder: 'title', fontSize: 88 }),
    createText({ text: 'My point', placeholder: 'body', y: 400 }),
    createText({ text: 'A third text', y: 800 }),
  ]
  doc.pages.push({
    ...createPage(),
    elements: [createText({ text: 'Second slide', fontSize: 88 })],
  })
  editor.loadDoc(doc)
  return doc
}

it('a deck with content is asked whether to keep it', async () => {
  deckWithContent()
  const applying = chooseAndApply(presentation())
  expect(overlays.dialog?.choices.map((c) => c.id)).toEqual(['keep', 'keep-page', 'add', 'design'])
  expect(overlays.dialog?.choices[0]).toMatchObject({
    label: 'Apply to every slide',
    primary: true,
  })
  finishDialog('design')
  await applying
  // the template's sample content, as before
  expect(editor.doc.pages[0]!.elements.map((e) => (e.type === 'text' ? e.text : ''))).toEqual([
    'Sample title',
    'Sample body',
  ])
})

it('applying a template is one undo step', async () => {
  const doc = deckWithContent()
  const before = editor.doc
  const applying = chooseAndApply(presentation())
  finishDialog('keep')
  await applying
  const [first, second] = editor.doc.pages
  expect(first!.background).toBe('#0b3d2e')
  expect(first!.elements.map((e) => (e.type === 'text' ? e.text : ''))).toEqual([
    'My title',
    'My point',
  ])
  expect(first!.notes).toBe('A third text')
  expect(second!.elements.map((e) => (e.type === 'text' ? e.text : ''))).toEqual(['Second slide'])
  expect(editor.doc.pages.map((p) => p.id)).toEqual(doc.pages.map((p) => p.id))
  expect(overlays.toast?.message).toBe('Template applied. Moved to the notes: 1.')
  editor.undo()
  expect(editor.doc).toBe(before)

  // this slide only
  editor.setPageIndex(1)
  const one = chooseAndApply(presentation())
  finishDialog('keep-page')
  await one
  expect(editor.doc.pages[0]).toBe(before.pages[0])
  expect(editor.doc.pages[1]!.background).toBe('#0b3d2e')
  editor.undo()
  expect(editor.doc).toBe(before)
})

it('a deck with only empty placeholders takes the template whole', async () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages[0]!.elements = [
    createText({ text: '', placeholder: 'title' }),
    createText({ text: '', placeholder: 'subtitle' }),
  ]
  editor.loadDoc(doc)
  await chooseAndApply(presentation())
  expect(overlays.dialog).toBeNull()
  expect(editor.doc.pages[0]!.elements.map((e) => (e.type === 'text' ? e.text : ''))).toEqual([
    'Sample title',
    'Sample body',
  ])
})
