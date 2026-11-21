// SPDX-License-Identifier: Apache-2.0
// The SVG editor's toasts are the editors' one shared toast (docs/spec/shell.md, One editor
// toast).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { setToastEmitter, type ToastData } from '@gladoffice/ui/toast-bus'
import { Editor } from '../store/editor.svelte'

const read = (file: string) => readFileSync(resolve(__dirname, '..', file), 'utf8')
afterEach(() => setToastEmitter(null))

it('SVG toasts go through the shared toast', () => {
  // the tabs share one host in the page; the editor keeps no toast of its own
  expect(read('mount.ts')).toContain("import('@gladoffice/ui/svelte/ToastHost.svelte')")
  expect(read('mount.ts')).toContain('setToastLoader(loadToastHost)')
  expect(read('App.svelte')).not.toContain('Toasts')
  const seen: ToastData[] = []
  setToastEmitter((toast) => seen.push(toast))
  const editor = new Editor()
  editor.showToast({ key: 'boolean.empty' })
  editor.showToast({ key: 'toast.placeImageFailed' }, 'error')
  // the notices of one import are one toast, one per line; empty ones are left out
  editor.showToasts(['Clip paths are left out.', '', 'Text is drawn in Helvetica.'])
  expect(seen).toEqual([
    { text: editor.t('boolean.empty'), kind: 'info' },
    { text: 'Unable to place that picture.', kind: 'error' },
    { text: 'Clip paths are left out.\nText is drawn in Helvetica.', kind: 'info' },
  ])
})
