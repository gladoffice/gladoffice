// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Templates inside the editor (docs/spec/editors.md, Design: Templates).
import { afterEach, expect, it } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { Template } from '../../types'
import { createDocument, createPage, createShape } from '../../utils/factory'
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
