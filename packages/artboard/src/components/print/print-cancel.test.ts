// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Print cancelled while its sheets are prepared (docs/spec/editors.md, Print).
import { flushSync } from 'svelte'
import { render } from '@testing-library/svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  fonts: [] as { come: () => void; fail: (error: Error) => void }[],
}))
vi.mock('../../fonts/loader', async (original) => ({
  ...(await original<object>()),
  // a slow connection: each print's fonts come, or fail, when the test says
  ensureDocumentFonts: () => new Promise<void>((come, fail) => h.fonts.push({ come, fail })),
  fontsSettled: async () => {},
}))

import { editor } from '../../store/editorStore.svelte'
import { createDocument, createText } from '../../utils/factory'
import PrintDialog from './PrintDialog.svelte'
import { stubBrowser } from '../test-editor'
import { ui } from '../uiState.svelte'
import { clearToast, lastToast } from '../../../dev/src/toasts'

beforeAll(stubBrowser)
afterEach(() => {
  ui.dialog = null
  h.fonts = []
  clearToast()
  document.body.replaceChildren()
})
const wait = async (ms: number) => {
  await new Promise((r) => setTimeout(r, ms))
  flushSync()
}

/** the Print dialog open on a page of text; what the browser's print is asked */
const openPrint = () => {
  const printed = vi.fn()
  window.print = printed
  const doc = createDocument({ width: 960, height: 540 })
  doc.pages[0]!.elements = [createText({ id: 't', text: 'Hi', x: 0, y: 0, width: 100, height: 40 })]
  editor.loadDoc(doc)
  ui.dialog = 'print'
  render(PrintDialog)
  flushSync()
  return printed
}
/** Print pressed: the `count`th print waits for its fonts */
const go = async (count: number) => {
  document.querySelector<HTMLButtonElement>('[data-print-go]')!.click()
  await vi.waitFor(() => expect(h.fonts).toHaveLength(count))
}
const cancel = () => {
  document.querySelector<HTMLButtonElement>('[data-close]')!.click()
  flushSync()
}

it('nothing prints after Cancel, and the dialog opened since stays', async () => {
  const printed = openPrint()
  await go(1)
  cancel()
  const afterCancel = ui.dialog
  ui.dialog = 'equation' // the person goes on with something else
  flushSync()
  h.fonts[0]!.come()
  await wait(1500)
  expect(afterCancel).toBe(null)
  expect(printed).not.toHaveBeenCalled()
  expect(ui.dialog).toBe('equation')
})

it('a print cancelled earlier does not take the sheets of the next one away', async () => {
  const printed = openPrint()
  await go(1)
  cancel()
  ui.dialog = 'print'
  flushSync()
  await go(2)
  h.fonts[1]!.come()
  await wait(5)
  h.fonts[0]!.come()
  await wait(1500)
  expect(printed).toHaveBeenCalledTimes(1)
  expect(ui.dialog).toBe(null)
})

it('a print that fails after Cancel says nothing', async () => {
  const printed = openPrint()
  await go(1)
  cancel()
  h.fonts[0]!.fail(new Error('offline'))
  await wait(300)
  expect(printed).not.toHaveBeenCalled()
  expect(lastToast()).toBeFalsy()
})

it('a browser that refuses to print is still reported', async () => {
  openPrint().mockImplementation(() => {
    throw new Error('refused')
  })
  await go(1)
  h.fonts[0]!.come()
  await vi.waitFor(() => expect(lastToast()?.text).toContain('Could not print'), 3000)
})
