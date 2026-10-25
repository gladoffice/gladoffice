// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Copy error details in Sheets' own error toasts (docs/spec/quality.md, Bug reports).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { setEditorErrorHandler } from '@gladoffice/platform/error-report'
import Toast from '../src/chrome/Toast.svelte'
import { showToast } from '../src/renderer/toast-bus'

let host: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (host) await unmount(host)
  host = undefined
  setEditorErrorHandler(undefined)
  document.body.replaceChildren()
})

const button = () =>
  [...document.querySelectorAll('button')].find((b) => b.textContent === 'Copy error details')

it('a Sheets error toast offers Copy error details', () => {
  const handler = vi.fn()
  setEditorErrorHandler(handler)
  host = mount(Toast, { target: document.body })
  flushSync()
  showToast('CSV exported')
  flushSync()
  expect(button()).toBeUndefined()
  const error = Object.assign(new Error('Disk full'), { stack: 'Error: Disk full\n    at csv' })
  showToast('Disk full', 'error', error)
  flushSync()
  button()!.click()
  expect(handler).toHaveBeenCalledWith({
    message: 'Disk full',
    stack: 'Error: Disk full\n    at csv',
  })

  setEditorErrorHandler(undefined)
  showToast('Save failed', 'error')
  flushSync()
  expect(button()).toBeUndefined()
})
