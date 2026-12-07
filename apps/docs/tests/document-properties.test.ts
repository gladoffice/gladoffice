// SPDX-License-Identifier: Apache-2.0
// File › Document properties… (docs/spec/font-embedding.md, 2): the Fonts section holds the
// shared list; OK stores the setting through the data side, which marks the document
// unsaved; Cancel changes nothing.
import { afterEach, expect, it, vi } from 'vitest'
import { createDocumentCommands, documentFileItems } from '../src/renderer/document-commands'
import { setModuleLang } from '@gladoffice/docs-core/i18n/locale'
import type { FontEmbedState } from '@gladoffice/platform/font-embed'
import DocumentProperties from '../src/web-svelte/DocumentProperties.svelte'
import { setGitFileInfo } from '../src/web/git-file-info'
import { act, render } from './helpers/native-test-ui'
import { strToU8, zipSync } from 'fflate'

const f = vi.hoisted(() => ({
  set: vi.fn(),
  state: vi.fn(),
  chosen: vi.fn(),
  choose: vi.fn(),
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
  setting: { embed: false, scope: 'characters', families: null },
})

/** a package holding only what Info reads */
const buildInfoDocx = () =>
  zipSync({
    '_rels/.rels': strToU8(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>',
    ),
    'docProps/core.xml': strToU8(
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Plan</dc:title><dc:creator>Ann</dc:creator></cp:coreProperties>',
    ),
  })

/** the file's Info as opened: a docx whose core.xml names a title and an author */
const opened = buildInfoDocx()
const infoHost = () => ({ opened: () => opened, chosen: f.chosen, choose: f.choose })

afterEach(() => {
  vi.clearAllMocks()
  document.body.replaceChildren()
})

async function open() {
  setModuleLang('en')
  f.state.mockResolvedValue(embedding())
  const onClose = vi.fn()
  const view = render(DocumentProperties, { onClose, lang: 'en', info: infoHost() })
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
  expect(dialog.querySelector('.font-scope')!.textContent).toContain('Used slices')
  act(() => dialog.querySelector<HTMLInputElement>('.font-scope input[value="slices"]')!.click())
  act(() => dialog.querySelector<HTMLButtonElement>('[data-document-properties-ok]')!.click())
  expect(f.set).toHaveBeenCalledExactlyOnceWith({ embed: true, scope: 'slices', families: null })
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

// Info (docs/spec/document-info.md)
const field = (dialog: Element, id: string) =>
  dialog.querySelector<HTMLInputElement>(`[data-section="info"] [data-field="${id}"]`)!
const authorNames = (dialog: Element) =>
  [...dialog.querySelectorAll<HTMLInputElement>('[data-author-name]')].map((input) => input.value)
const type = (input: HTMLInputElement, value: string) =>
  act(() => {
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })

it("Info is the first section and shows the document's values", async () => {
  f.chosen.mockReturnValue(null)
  const { view, dialog } = await open()
  const sections = [...dialog.querySelectorAll('[data-section]')].map((s) =>
    s.getAttribute('data-section'),
  )
  expect(sections).toEqual(['info', 'fonts'])
  expect(dialog.querySelector('[data-section="info"] h3')!.textContent).toBe('Info')
  expect(field(dialog, 'title').value).toBe('Plan')
  expect(authorNames(dialog)).toEqual(['Ann'])
  expect(field(dialog, 'company').value).toBe('')
  expect(field(dialog, 'description').tagName).toBe('TEXTAREA')
  expect(
    dialog.querySelector('label[for="' + field(dialog, 'subject').id + '"]')!.textContent,
  ).toBe('Subject')
  await view.unmount()

  // the session's choice wins over the file's
  f.chosen.mockReturnValue({ title: 'Chosen' })
  const again = await open()
  expect(field(again.dialog, 'title').value).toBe('Chosen')
  expect(authorNames(again.dialog)).toEqual([])
  await again.view.unmount()
})

it(".gladdoc's own Info shows what the Word package cannot hold", async () => {
  f.chosen.mockReturnValue(null)
  setGitFileInfo({
    title: 'Plan',
    authors: [{ name: 'Ann', role: 'editor' }],
    license: 'CC-BY-4.0',
    language: ['de', 'en'],
  })
  try {
    const { view, dialog } = await open()
    expect(authorNames(dialog)).toEqual(['Ann'])
    // the role field is the shared Select: its trigger's value is the chosen role
    expect(dialog.querySelector<HTMLButtonElement>('[data-author-role]')!.value).toBe('editor')
    expect(field(dialog, 'license').value).toBe('CC-BY-4.0')
    expect(field(dialog, 'language').value).toContain('de')
    await view.unmount()
  } finally {
    setGitFileInfo(null)
  }
})

it('OK stores a changed Info and marks the document unsaved; Cancel stores nothing', async () => {
  f.chosen.mockReturnValue(null)
  const first = await open()
  type(field(first.dialog, 'company'), 'Acme')
  act(() => first.dialog.querySelector<HTMLButtonElement>('[data-author-remove]')!.click())
  type(field(first.dialog, 'keywords'), 'plan; 2027')
  act(() => first.dialog.querySelector<HTMLButtonElement>('[data-document-properties-ok]')!.click())
  expect(f.choose).toHaveBeenCalledExactlyOnceWith({
    title: 'Plan',
    keywords: ['plan', '2027'],
    company: 'Acme',
  })
  await first.view.unmount()

  const second = await open()
  type(field(second.dialog, 'title'), 'Other')
  act(() =>
    second.dialog.querySelector<HTMLButtonElement>('[data-document-properties-cancel]')!.click(),
  )
  // OK without a change stores nothing either
  await second.view.unmount()
  const third = await open()
  act(() => third.dialog.querySelector<HTMLButtonElement>('[data-document-properties-ok]')!.click())
  expect(f.choose).toHaveBeenCalledOnce()
  await third.view.unmount()
})
