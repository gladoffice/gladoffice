// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Export dialog's page range (docs/spec/video.md, 4): a video exports whole by default.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createPage } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import ExportDialog from './ExportDialog.svelte'

vi.mock('../config', () => ({ getEditorConfig: () => ({ saveExport: vi.fn() }) }))

afterEach(() => {
  ui.dialog = null
  document.body.replaceChildren()
})

const pagesChoice = async (kind: 'video' | undefined) => {
  const doc = createDocument({ width: 1920, height: 1080 })
  editor.loadDoc({ ...doc, ...(kind ? { kind } : {}), pages: [doc.pages[0]!, createPage('#ffffff')] })
  render(ExportDialog)
  ui.dialog = 'export'
  flushSync()
  await fireEvent.click(document.querySelector('[title="Export as Video"]')!)
  await tick()
  const pressed = (label: RegExp) =>
    [...document.querySelectorAll('button')]
      .find((b) => label.test(b.textContent ?? ''))
      ?.getAttribute('aria-pressed')
  return { all: pressed(/^All \(2\)$/), current: pressed(/^Current page$/) }
}

it('a video document exports all its scenes unless the user picks its current one', async () => {
  expect(await pagesChoice('video')).toEqual({ all: 'true', current: 'false' })
})

it('a design exports its current page by default', async () => {
  expect(await pagesChoice(undefined)).toEqual({ all: 'false', current: 'true' })
})
