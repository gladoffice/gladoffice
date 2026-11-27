// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Shortcut display (docs/spec/quality.md): on a Mac the design editor shows ⌘ ⌥ ⇧ in Apple's
// order, in its tooltips and in its Keyboard shortcuts list.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import type { DocKind } from '../../types'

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

const mounted: ReturnType<typeof mount>[] = []
afterEach(async () => {
  for (const component of mounted.reverse()) await unmount(component)
  mounted.length = 0
  ui.dialog = null
  document.body.replaceChildren()
})

const rowKeys = (label: string) =>
  [...document.querySelectorAll('.shortcuts-row')]
    .filter((row) => row.querySelector('.shortcuts-label')?.textContent === label)
    .map((row) => row.querySelector('kbd')?.textContent)

it('the design editor shows Mac keys on a Mac', () => {
  editor.loadDoc(createDocument({ width: 1000, height: 800 }))
  mounted.push(mount(StatusBar, { target: document.body }))
  flushSync()
  expect(document.querySelector('[aria-label="Present"]')!.getAttribute('title')).toBe(
    'Present full screen (⌥⌘P)',
  )
  mounted.push(mount(ShortcutsDialog, { target: document.body }))
  document.querySelector<HTMLButtonElement>('[data-shortcuts-button]')!.click()
  flushSync()
  expect(rowKeys('Undo / redo')).toEqual(['⌘Z / ⇧⌘Z'])
  expect(rowKeys('Duplicate while moving')).toEqual(['⌘-drag / ⌥-drag'])
  expect(rowKeys('Fit width')).toEqual(['⌥⌘0'])
  expect(rowKeys('Edit text, type in a shape, crop image, fill photo frame')).toEqual([
    'Enter / F2 / double-click',
  ])
  expect(rowKeys('Move without snapping')).toEqual([])
  expect(rowKeys('Keep or free the proportions')).toEqual(['⇧-drag a corner'])
  expect(rowKeys('Resize from the centre')).toEqual(['⌘-drag a handle'])
  expect(rowKeys('Rotate in 15° steps')).toEqual(['⇧-rotate'])
  expect(rowKeys('Select the next / previous object')).toEqual(['Tab / ⇧Tab'])
  const headings = [...document.querySelectorAll('.shortcuts-group-title')].map(
    (heading) => heading.textContent,
  )
  expect(headings.slice(headings.indexOf('Arrange'), headings.indexOf('View') + 1)).toEqual([
    'Arrange',
    'Text',
    'View',
  ])
  expect(headings).toContain('In the show')
  expect(rowKeys('List level down / up')).toEqual(['Tab / ⇧Tab'])
  expect(rowKeys('Font size up / down 1 pt')).toEqual(['⌘] / ⌘['])
  expect(rowKeys('Grow / shrink font')).toEqual(['⇧⌘> / ⇧⌘<'])
  expect(rowKeys('Next / previous page')).toEqual(['PgDn / PgUp', 'Scroll at a fit'])
})

it.each<[DocKind, string]>([
  ['deck', 'New slide'],
  ['video', 'Add scene'],
  ['design', 'Add page'],
  ['site', 'Add page'],
  ['app', 'Add page'],
])('the %s shortcuts list names what ⌘M adds and shows the in-show keys', (kind, addLabel) => {
  editor.loadDoc({ ...createDocument({ width: 1000, height: 800 }), kind })
  ui.dialog = 'shortcuts'
  mounted.push(mount(ShortcutsDialog, { target: document.body }))
  flushSync()
  expect(rowKeys(addLabel)).toEqual(['⌘M'])
  expect(rowKeys('Presenter view')).toEqual(kind === 'deck' ? ['⌥F5'] : [])
  expect(rowKeys('Next')).toEqual(['Click / N / → / Space'])
  expect(rowKeys('Previous')).toEqual(['P / ← / Backspace'])
  expect(rowKeys('Pause or resume')).toEqual(['S / +'])
  expect(rowKeys('Show the next hidden slide')).toEqual(['H'])
  expect(rowKeys('Black / white screen')).toEqual(['B / W'])
})
