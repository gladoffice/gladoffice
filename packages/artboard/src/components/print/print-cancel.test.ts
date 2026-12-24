// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Print cancelled while its sheets are prepared (docs/spec/editors.md, Print).
import { flushSync } from 'svelte'
import { render } from '@testing-library/svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ fonts: undefined as undefined | (() => void) }))
vi.mock('../../fonts/loader', async (original) => ({
  ...(await original<object>()),
  // a slow connection: the document's fonts come when the test says
  ensureDocumentFonts: () => new Promise<void>((r) => (h.fonts = r)),
  fontsSettled: async () => {},
}))

import { editor } from '../../store/editorStore.svelte'
import { createDocument, createText } from '../../utils/factory'
import PrintDialog from './PrintDialog.svelte'
import { stubBrowser } from '../test-editor'
import { ui } from '../uiState.svelte'

beforeAll(stubBrowser)
afterEach(() => {
  ui.dialog = null
  document.body.replaceChildren()
})
const wait = async (ms: number) => {
  await new Promise((r) => setTimeout(r, ms))
  flushSync()
}

it('nothing prints after Cancel, and the dialog opened since stays', async () => {
  const printed = vi.fn()
  window.print = printed
  const doc = createDocument({ width: 960, height: 540 })
  doc.pages[0]!.elements = [createText({ id: 't', text: 'Hi', x: 0, y: 0, width: 100, height: 40 })]
  editor.loadDoc(doc)
  ui.dialog = 'print'
  render(PrintDialog)
  flushSync()
  document.querySelector<HTMLButtonElement>('[data-print-go]')!.click()
  await vi.waitFor(() => expect(h.fonts).toBeTypeOf('function'))
  const cancel = document.querySelector<HTMLButtonElement>('[data-close]')
  cancel!.click()
  flushSync()
  const afterCancel = ui.dialog
  ui.dialog = 'equation' // the person goes on with something else
  flushSync()
  h.fonts!()
  await wait(1500)
  expect(afterCancel).toBe(null)
  expect(printed).not.toHaveBeenCalled()
  expect(ui.dialog).toBe('equation')
})
