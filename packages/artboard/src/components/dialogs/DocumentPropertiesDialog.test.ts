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
  setting: { embed: true, subset: true, families: null },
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
  flushSync()
  document.querySelector<HTMLButtonElement>('[data-document-properties-ok]')!.click()
  flushSync()
  expect(f.setFontEmbedSetting).toHaveBeenCalledExactlyOnceWith(editor, {
    embed: true,
    subset: true,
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
