// SPDX-License-Identifier: Apache-2.0
// File › Document properties… (docs/spec/font-embedding.md, 2): the Fonts section holds the
// shared list; OK stores the setting through the data side, which marks the document
// unsaved; Cancel changes nothing.
import { afterEach, expect, it, vi } from 'vitest'
import { createDocumentCommands, documentFileItems } from '../src/renderer/document-commands'
import { setModuleLang } from '@gladoffice/docs-core/i18n/locale'
import type { FontEmbedState } from '@gladoffice/platform/font-embed'
import DocumentProperties from '../src/web-svelte/DocumentProperties.svelte'
import { act, render } from './helpers/native-test-ui'

const f = vi.hoisted(() => ({
  set: vi.fn(),
  state: vi.fn(),
}))
// the data side (apps/docs/src/web/font-embedding.ts)
vi.mock('../src/web-svelte/font-embedding-data', () => ({
  loadFontEmbedding: async () => ({
    currentFontEmbedding: () => ({ state: f.state, set: f.set }),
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
      family: 'Calibri',
      status: 'metric-only',
      selectable: false,
      checked: false,
      star: false,
      styles: ['regular'],
    },
  ],
  setting: { embed: false, subset: true, families: null },
})

afterEach(() => {
  vi.clearAllMocks()
  document.body.replaceChildren()
})

async function open() {
  setModuleLang('en')
  f.state.mockResolvedValue(embedding())
  const onClose = vi.fn()
  const view = render(DocumentProperties, { onClose, lang: 'en' })
  const dialog = view.container.querySelector<HTMLElement>('.docs-document-properties')!
  await vi.waitFor(() => expect(dialog.querySelector('.font-embed-switch input')).not.toBeNull())
  await vi.waitFor(() =>
    expect(dialog.querySelector<HTMLInputElement>('.font-embed-switch input')!.disabled).toBe(
      false,
    ),
  )
  return { view, dialog, onClose }
}

it('Document properties changes the setting and marks the document unsaved', async () => {
  // the File menu item
  setModuleLang('en')
  const documentProperties = vi.fn()
  const commands = createDocumentCommands({
    hasDocument: () => true,
    print: vi.fn(),
    exportHtml: vi.fn(async () => {}),
    documentProperties,
    preferences: vi.fn(),
    shortcuts: vi.fn(),
    zoom: vi.fn(),
    canIndent: () => true,
    hangingIndent: vi.fn(),
  })
  const item = documentFileItems(commands).find(
    (entry) => entry.command === 'file.document-properties',
  )!
  expect(item.label).toBe('Document properties…')
  await item.onSelect()
  expect(documentProperties).toHaveBeenCalledOnce()

  // OK stores the changed setting
  const { view, dialog, onClose } = await open()
  expect(dialog.querySelector('.gladoffice-dialog-title')!.textContent).toBe('Document properties')
  expect(dialog.querySelector('[data-section="fonts"] h3')!.textContent).toBe('Fonts')
  expect(dialog.querySelector('.font-embed-switch')!.textContent).toContain('Embed fonts')
  act(() => dialog.querySelector<HTMLInputElement>('.font-embed-switch input')!.click())
  expect(dialog.querySelector('[data-family="Calibri"] .font-embed-status')!.textContent).toBe(
    'Drawn with a compatible font; not embedded',
  )
  act(() => dialog.querySelector<HTMLButtonElement>('[data-document-properties-ok]')!.click())
  expect(f.set).toHaveBeenCalledExactlyOnceWith({ embed: true, subset: true, families: null })
  expect(onClose).toHaveBeenCalledOnce()
  await view.unmount()

  // Cancel changes nothing, even after a change
  const second = await open()
  act(() => second.dialog.querySelector<HTMLInputElement>('.font-embed-switch input')!.click())
  act(() =>
    second.dialog.querySelector<HTMLButtonElement>('[data-document-properties-cancel]')!.click(),
  )
  expect(second.onClose).toHaveBeenCalledOnce()
  expect(f.set).toHaveBeenCalledOnce()
  await second.view.unmount()

  // OK without a change stores nothing
  const third = await open()
  act(() => third.dialog.querySelector<HTMLButtonElement>('[data-document-properties-ok]')!.click())
  expect(f.set).toHaveBeenCalledOnce()
  await third.view.unmount()
})
