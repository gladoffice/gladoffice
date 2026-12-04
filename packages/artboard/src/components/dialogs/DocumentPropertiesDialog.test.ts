// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// File › Document properties… (docs/spec/font-embedding.md, 2): the Fonts section holds the
// shared list; OK stores the setting through the data side, which marks the document
// unsaved; Cancel changes nothing.
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import type { FontEmbedState } from '@gladoffice/platform/font-embed'
import { editor } from '../../store/editorStore.svelte'
import { createDocument } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import DocumentPropertiesDialog from './DocumentPropertiesDialog.svelte'

const f = vi.hoisted(() => ({
  fontEmbedState: vi.fn(),
  setFontEmbedSetting: vi.fn(),
}))
// the data side (packages/artboard/src/fonts/embedding.ts)
vi.mock('./font-embedding-data', () => ({
  loadFontEmbedding: async () => ({
    fontEmbedState: f.fontEmbedState,
    setFontEmbedSetting: f.setFontEmbedSetting,
  }),
}))

const embedding = (): FontEmbedState => ({
  rows: [
    {
      family: 'Lora',
      status: 'hosted',
      selectable: true,
      checked: true,
      star: false,
      styles: ['regular'],
    },
    {
      family: 'Gill Sans',
      status: 'device',
      selectable: true,
      checked: false,
      star: true,
      styles: ['bold'],
    },
  ],
  setting: { embed: true, scope: 'characters', families: null },
})

afterEach(() => {
  ui.dialog = null
  vi.clearAllMocks()
  document.body.replaceChildren()
})

async function open() {
  f.fontEmbedState.mockResolvedValue(embedding())
  ui.dialog = 'document-properties'
  flushSync()
  const box = (family: string) =>
    document.querySelector<HTMLInputElement>(`.font-embed-row[data-family="${family}"] input`)
  await vi.waitFor(() => expect(box('Gill Sans')).not.toBeNull())
  return box
}

it('Document properties changes the setting and marks the document unsaved', async () => {
  editor.loadDoc(createDocument({ width: 1080, height: 1080 }))
  const pane = render(DocumentPropertiesDialog)
  // closed: nothing asked
  expect(f.fontEmbedState).not.toHaveBeenCalled()

  let box = await open()
  expect(f.fontEmbedState).toHaveBeenCalledWith(editor)
  const dialog = document.querySelector('[data-document-properties]')!
  expect(dialog.closest('dialog')!.querySelector('.gladoffice-dialog-title')!.textContent).toBe(
    'Document properties',
  )
  expect(dialog.querySelector('[data-section="fonts"] h3')!.textContent).toBe('Fonts')
  box('Gill Sans')!.click()
  dialog.querySelector<HTMLInputElement>('.font-scope input[value="slices"]')!.click()
  flushSync()
  document.querySelector<HTMLButtonElement>('[data-document-properties-ok]')!.click()
  flushSync()
  expect(f.setFontEmbedSetting).toHaveBeenCalledExactlyOnceWith(editor, {
    embed: true,
    scope: 'slices',
    families: ['Lora', 'Gill Sans'],
  })
  expect(ui.dialog).toBeNull()

  // Cancel changes nothing, even after a change
  box = await open()
  box('Lora')!.click()
  flushSync()
  document.querySelector<HTMLButtonElement>('[data-document-properties-cancel]')!.click()
  flushSync()
  expect(ui.dialog).toBeNull()
  expect(f.setFontEmbedSetting).toHaveBeenCalledOnce()

  // OK without a change stores nothing
  await open()
  document.querySelector<HTMLButtonElement>('[data-document-properties-ok]')!.click()
  flushSync()
  expect(f.setFontEmbedSetting).toHaveBeenCalledOnce()
  pane.unmount()
})

// Info (docs/spec/document-info.md)
const infoField = (id: string) =>
  document.querySelector<HTMLInputElement>(`[data-section="info"] [data-field="${id}"]`)
const fieldIds = () =>
  [...document.querySelectorAll('[data-section="info"] [data-field]')].map((el) =>
    el.getAttribute('data-field'),
  )
const type = (id: string, value: string) => {
  const input = infoField(id)!
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
}
const button = (which: 'ok' | 'cancel') => {
  document.querySelector<HTMLButtonElement>(`[data-document-properties-${which}]`)!.click()
  flushSync()
}

it("Info is the first section and shows the document's values", async () => {
  const doc = createDocument({ width: 1080, height: 1080 })
  doc.info = { title: 'Menu', authors: [{ name: 'Ann' }], description: 'Lunch' }
  editor.loadDoc(doc)
  const pane = render(DocumentPropertiesDialog)
  await open()
  const sections = [...document.querySelectorAll('[data-section]')].map((s) =>
    s.getAttribute('data-section'),
  )
  expect(sections).toEqual(['info', 'fonts'])
  expect(document.querySelector('[data-section="info"] h3')!.textContent).toBe('Info')
  expect(infoField('title')!.value).toBe('Menu')
  expect(document.querySelector<HTMLInputElement>('[data-author-name]')!.value).toBe('Ann')
  expect(infoField('description')!.value).toBe('Lunch')
  expect(document.querySelector(`label[for="${infoField('title')!.id}"]`)!.textContent).toBe(
    'Title',
  )
  pane.unmount()
})

const COMMON = [
  'title',
  'authors',
  'description',
  'keywords',
  'language',
  'license',
  'licenseText',
  'source',
]

it("Design shows the common fields, Slides also Office's three", async () => {
  editor.loadDoc(createDocument({ width: 1080, height: 1080 }))
  let pane = render(DocumentPropertiesDialog)
  await open()
  expect(fieldIds()).toEqual(COMMON)
  pane.unmount()
  ui.dialog = null
  const deck = createDocument({ width: 1920, height: 1080 })
  deck.kind = 'deck'
  editor.loadDoc(deck)
  pane = render(DocumentPropertiesDialog)
  await open()
  expect(fieldIds()).toEqual([...COMMON, 'subject', 'category', 'company'])
  pane.unmount()
})

it('OK stores a changed Info and marks the document unsaved; Cancel stores nothing', async () => {
  const deck = createDocument({ width: 1920, height: 1080 })
  deck.kind = 'deck'
  deck.info = { title: 'Plan', company: 'Acme' }
  editor.loadDoc(deck)
  const pane = render(DocumentPropertiesDialog)

  // Cancel stores nothing
  await open()
  type('title', 'Other')
  button('cancel')
  expect(editor.doc.info).toEqual({ title: 'Plan', company: 'Acme' })
  expect(editor.dirty).toBe(false)

  // OK without a change stores nothing
  await open()
  button('ok')
  expect(editor.dirty).toBe(false)

  // OK stores the change as one undo step
  await open()
  type('subject', 'Spring')
  type('company', '')
  type('license', 'CC0-1.0')
  button('ok')
  expect(editor.doc.info).toEqual({ title: 'Plan', license: 'CC0-1.0', subject: 'Spring' })
  expect(editor.dirty).toBe(true)
  editor.undo()
  expect(editor.doc.info).toEqual({ title: 'Plan', company: 'Acme' })
  pane.unmount()
})
