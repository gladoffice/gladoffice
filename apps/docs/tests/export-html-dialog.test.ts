// SPDX-License-Identifier: Apache-2.0
// File › Export › HTML asks How much of each font (docs/spec/font-embedding.md, 7).
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import ExportHtmlDialog from '../src/web-svelte/ExportHtmlDialog.svelte'
import { htmlExportDialog } from '../src/renderer/html-export-dialog.svelte'
import { renderNative } from './helpers/native-component'

afterEach(() => {
  htmlExportDialog.request = null
  htmlExportDialog.scope = 'slices'
  document.body.replaceChildren()
})

function open() {
  const run = vi.fn()
  const onClose = vi.fn(() => (htmlExportDialog.request = null))
  htmlExportDialog.request = { run }
  const host = document.createElement('div')
  document.body.appendChild(host)
  renderNative(ExportHtmlDialog, { lang: 'en', onClose }, host)
  flushSync()
  const radios = () => [...host.querySelectorAll<HTMLInputElement>('.font-scope input')]
  const exportButton = () => host.querySelector<HTMLButtonElement>('[data-export-html]')!
  return { host, run, onClose, radios, exportButton }
}

it('Export HTML asks the font scope, Used slices first, and exports with the choice', () => {
  const first = open()
  expect(first.host.querySelector('dialog')!.getAttribute('aria-label')).toBe('Export HTML')
  expect(first.radios().map((input) => [input.value, input.checked])).toEqual([
    ['font', false],
    ['slices', true],
    ['characters', false],
  ])
  expect(first.host.querySelector('.font-scope')!.textContent).toContain('How much of each font')
  first.exportButton().click()
  expect(first.run).toHaveBeenCalledExactlyOnceWith('slices')
  expect(first.onClose).toHaveBeenCalledOnce()

  // another choice exports with it, and the next export starts from it (this session)
  document.body.replaceChildren()
  const second = open()
  second.radios()[2]!.click()
  flushSync()
  second.exportButton().click()
  expect(second.run).toHaveBeenCalledExactlyOnceWith('characters')
  document.body.replaceChildren()
  const third = open()
  expect(third.radios().find((input) => input.checked)!.value).toBe('characters')
})
