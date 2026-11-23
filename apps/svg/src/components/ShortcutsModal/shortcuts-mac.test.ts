// SPDX-License-Identifier: Apache-2.0
// Shortcut display (docs/spec/quality.md): on a Mac the SVG editor shows ⌘ ⌥ ⇧ in Apple's
// order, in its menus and in its Keyboard shortcuts list.
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('@gladoffice/i18n', async (actual) => {
  const i18n = await actual<typeof import('@gladoffice/i18n')>()
  return {
    ...i18n,
    IS_MAC: true,
    platformShortcuts: (text: string, lang?: import('@gladoffice/i18n').Lang, mac = true) =>
      i18n.platformShortcuts(text, lang, mac),
  }
})

const { Editor, editorContext } = await import('../../store/editor.svelte')
const { default: MenuBar } = await import('../MenuBar/MenuBar.svelte')
const { default: ShortcutsModal } = await import('./ShortcutsModal.svelte')

afterEach(() => document.body.replaceChildren())

it('the SVG editor shows Mac keys on a Mac', () => {
  const editor = new Editor()
  const bar = render(MenuBar, {
    context: editorContext(editor),
    props: { onImportLottie: () => {} },
  })
  bar.getByRole('button', { name: 'Edit' }).click()
  flushSync()
  const redo = bar.getAllByRole('menuitem').find((item) => item.textContent?.includes('Redo'))!
  expect(redo.querySelector('kbd')?.textContent).toBe('⇧⌘Z')
  bar.unmount()

  const list = render(ShortcutsModal, {
    context: editorContext(editor),
    props: { onClose: () => {} },
  })
  const row = (label: string) =>
    [...list.container.ownerDocument.querySelectorAll('.shortcuts-row')]
      .filter((item) => item.querySelector('.shortcuts-label')?.textContent === label)
      .map((item) => item.querySelector('.shortcuts-value')?.textContent)
  expect(row('Bring selected layers to the front')).toEqual(['⇧⌘]'])
  expect(row('Move without snapping')).toEqual(['⌘-drag'])
})
