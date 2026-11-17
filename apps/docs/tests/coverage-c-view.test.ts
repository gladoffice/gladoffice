// SPDX-License-Identifier: Apache-2.0
// View commands in a mounted Docs root: Dark Mode darkens the page and remembers the choice,
// New Tab hands the open document to the shell as a copy (docs/testing/coverage.md).
import { expect, it } from 'vitest'
import { flushSync } from 'svelte'
import { nativeRetirementDocs } from './helpers/native-retirement-docs'
import { DARK_PAGE_KEY } from '../src/renderer/dark-page-pref'

type View = Awaited<ReturnType<typeof nativeRetirementDocs>>

/** a View ribbon control by its coverage id (data-command) */
function viewButton(view: View, command: string) {
  view.target.querySelector<HTMLButtonElement>('[data-ribbon-tab="view"]')!.click()
  flushSync()
  const button = view.target.querySelector<HTMLButtonElement>(`[data-command="${command}"]`)
  expect(button, command).not.toBeNull()
  return button!
}

it('Docs View Dark Mode darkens the page, keeps the document and remembers the choice', async () => {
  const view = await nativeRetirementDocs()
  const { editor } = view.controller
  editor.commands.insertContent('Dark page text')
  flushSync()
  const before = editor.state.doc
  const workspace = () => view.target.querySelector('.workspace')!
  expect(workspace().classList.contains('page-dark')).toBe(false)
  expect(localStorage.getItem(DARK_PAGE_KEY)).toBeNull()
  viewButton(view, 'view.ribbonDarkMode').click()
  flushSync()
  expect(view.controller.darkPage).toBe(true)
  expect(workspace().classList.contains('page-dark')).toBe(true)
  expect(viewButton(view, 'view.ribbonDarkMode').getAttribute('aria-pressed')).toBe('true')
  expect(localStorage.getItem(DARK_PAGE_KEY)).toBe('1')
  expect(editor.state.doc).toBe(before)
  viewButton(view, 'view.ribbonDarkMode').click()
  flushSync()
  expect(workspace().classList.contains('page-dark')).toBe(false)
  // an explicit off is remembered too, so a dark UI theme does not bring it back
  expect(localStorage.getItem(DARK_PAGE_KEY)).toBe('0')
  expect(editor.state.doc).toBe(before)
})

it('Docs View New Tab asks the host to open a copy of the open document', async () => {
  const view = await nativeRetirementDocs()
  viewButton(view, 'view.ribbonNewTab').click()
  flushSync()
  await Promise.resolve()
  expect(view.host.openCopy).toHaveBeenCalledOnce()
  expect(view.host.requestNew).not.toHaveBeenCalled()
})
