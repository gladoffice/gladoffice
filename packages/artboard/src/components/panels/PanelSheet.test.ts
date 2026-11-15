// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Phones: the Draw sheet leaves the canvas above it reachable while a pen is armed
// (docs/spec/editors.md, Draw tab).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, expect, it } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createShape } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import PanelSheet from './PanelSheet.svelte'
import { loadLazyParts } from '../lazy-parts'

// the dialogs and panels load when first shown; the app's idle preload fetches them early
beforeAll(() => loadLazyParts())

afterEach(() => {
  ui.pen = null
  editor.activePanel = null
  document.body.replaceChildren()
})

it('with a pen armed the Draw sheet has no scrim and a stroke does not close it', async () => {
  const doc = createDocument({ width: 1080, height: 1080 })
  editor.loadDoc(doc)
  editor.activePanel = 'draw'
  render(PanelSheet)
  flushSync()
  // the scrim closes other sheets; before a pen is armed, it closes this one too
  expect(document.querySelector('[data-sheet-scrim]')).not.toBeNull()
  await fireEvent.click(document.querySelector<HTMLButtonElement>('[data-draw-panel] button')!)
  flushSync()
  expect(ui.pen).not.toBeNull()
  expect(document.querySelector('[data-sheet-scrim]')).toBeNull()
  // a stroke on the canvas is a change to the document: the sheet and the pen stay
  editor.addElements([createShape({ id: 'ink', ink: true })], { select: false })
  flushSync()
  expect(editor.activePanel).toBe('draw')
  expect(ui.pen).not.toBeNull()
})
