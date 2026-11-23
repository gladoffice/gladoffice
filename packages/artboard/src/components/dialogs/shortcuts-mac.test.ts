// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Shortcut display (docs/spec/quality.md): on a Mac the design editor shows ⌘ ⌥ ⇧ in Apple's
// order, in its tooltips and in its Keyboard shortcuts list.
import { flushSync, mount, unmount } from 'svelte'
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

const { editor } = await import('../../store/editorStore.svelte')
const { createDocument } = await import('../../utils/factory')
const { ui } = await import('../uiState.svelte')
const { default: StatusBar } = await import('../panels/StatusBar.svelte')
const { default: ShortcutsDialog } = await import('./ShortcutsDialog.svelte')

afterEach(() => {
  ui.dialog = null
  document.body.replaceChildren()
})

const rowKeys = (label: string) =>
  [...document.querySelectorAll('.shortcuts-row')]
    .find((row) => row.querySelector('.shortcuts-label')?.textContent === label)
    ?.querySelector('.shortcuts-value')?.textContent

it('the design editor shows Mac keys on a Mac', () => {
  editor.loadDoc(createDocument({ width: 1000, height: 800 }))
  const bar = mount(StatusBar, { target: document.body })
  flushSync()
  expect(document.querySelector('[aria-label="Present"]')!.getAttribute('title')).toBe(
    'Present full screen (⌥⌘P)',
  )
  unmount(bar)

  ui.dialog = 'shortcuts'
  const list = mount(ShortcutsDialog, { target: document.body })
  flushSync()
  expect(rowKeys('Undo / redo')).toBe('⌘Z / ⇧⌘Z')
  expect(rowKeys('Duplicate while moving')).toBe('⌥-drag')
  expect(rowKeys('Fit width')).toBe('⌥⌘0')
  unmount(list)
})
