// SPDX-License-Identifier: Apache-2.0
// Code mode when the pane's own chunk cannot load (docs/spec/svg-editor.md, Code mode).
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { mountApp } from '../../hooks/test/app-testing'
import { Editor } from '../../store/editor.svelte'
import { enterMode } from '../../store/mode'

vi.mock('../../lazy-parts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lazy-parts')>()
  const { lazyPart } = await import('@gladoffice/ui/svelte/lazy-part')
  return {
    ...actual,
    codePane: lazyPart(() =>
      Promise.reject(new Error('Failed to fetch dynamically imported module')),
    ),
  }
})

afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

it("offline, the pane's chunk failing says to reload the page, on each entry", async () => {
  const toast = vi.spyOn(Editor.prototype, 'showToast')
  const { editor } = mountApp()
  const reload = ['The code editor could not be loaded. Reload the page to try again.', 'error']
  enterMode(editor, 'code')
  flushSync()
  await vi.waitFor(() => expect(toast).toHaveBeenCalledWith(...reload), { timeout: 20_000 })
  enterMode(editor, 'design')
  flushSync()
  enterMode(editor, 'code')
  flushSync()
  await vi.waitFor(() => expect(toast).toHaveBeenCalledTimes(2), { timeout: 20_000 })
  expect(toast).toHaveBeenLastCalledWith(...reload)
})
