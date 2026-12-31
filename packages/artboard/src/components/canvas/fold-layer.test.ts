// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A folded page on the canvas (docs/spec/leaflets.md, Editor).
import { flushSync } from 'svelte'
import { afterEach, beforeAll, expect, it } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { lazyParts } from '../lazy-parts'
import { overlays } from '../overlays.svelte'
import { ui } from '../uiState.svelte'
import { closeEditor, openEditor, stubBrowser } from '../test-editor'
import { pageItems } from './contextMenu'

beforeAll(async () => {
  stubBrowser()
  await lazyParts.fold.load()
})
afterEach(() => {
  overlays.menu = null
  ui.foldGuides = true
  closeEditor()
})

const names = () =>
  [...document.querySelectorAll('[data-fold-panel]')].map((n) => n.textContent!.trim())
const entry = (label: string) => {
  for (const item of pageItems())
    if (item !== 'divider' && 'onClick' in item && item.label === label) return item
}

it('a folded page shows its lines and names, and the menu hides them', async () => {
  await openEditor([], { width: 1123, height: 794 })
  expect(names()).toEqual([])
  expect(entry('Hide fold guides')).toBeUndefined()
  editor.resizeDoc(1123, 794, true, { type: 'roll' })
  flushSync()
  expect(names()).toEqual(['Inside flap', 'Back cover', 'Cover'])
  expect(document.querySelectorAll('[data-fold-line="v"]')).toHaveLength(2)
  // beside the page, never on it, and no part of what is exported
  expect(document.querySelector('[data-fold-panel]')!.closest('.artboard-page-shell')).toBeNull()
  editor.addPage()
  flushSync()
  expect(names()).toEqual(['Inside 1', 'Inside 2', 'Inside 3'])
  entry('Hide fold guides')!.onClick()
  flushSync()
  expect(names()).toEqual([])
  expect(entry('Show fold guides')).toBeDefined()
})
