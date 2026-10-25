// SPDX-License-Identifier: Apache-2.0
// Copy error details in Docs' own error toasts (docs/spec/quality.md, Bug reports).
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { showToast } from '@gladoffice/docs-core/components/toast-bus'
import { setEditorErrorHandler } from '@gladoffice/platform/error-report'
import ToastHost from '../src/web-svelte/ToastHost.svelte'

let host: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (host) await unmount(host)
  host = undefined
  setEditorErrorHandler(undefined)
  document.body.replaceChildren()
})

const button = () =>
  [...document.querySelectorAll('button')].find((b) => b.textContent === 'Copy error details')

it('a Docs error toast offers Copy error details', () => {
  const handler = vi.fn()
  setEditorErrorHandler(handler)
  host = mount(ToastHost, { target: document.body, props: { lang: 'en' } })
  flushSync()
  showToast('Saved', 'success')
  flushSync()
  expect(button()).toBeUndefined()

  const error = Object.assign(new Error('Compare failed: bad zip'), {
    stack: 'Error: bad zip\n    at compare (docs.js:3:4)',
  })
  showToast('Compare failed: bad zip', 'error', error)
  flushSync()
  button()!.click()
  expect(handler).toHaveBeenCalledWith({
    message: 'Compare failed: bad zip',
    stack: 'Error: bad zip\n    at compare (docs.js:3:4)',
  })
  // a toast with only its text reports the text
  showToast('The file could not be opened', 'error')
  flushSync()
  button()!.click()
  expect(handler).toHaveBeenLastCalledWith({ message: 'The file could not be opened' })
})

it('without a host to take the report, an error toast has no button', () => {
  host = mount(ToastHost, { target: document.body, props: { lang: 'en' } })
  flushSync()
  showToast('Print failed', 'error')
  flushSync()
  expect(document.body.textContent).toContain('Print failed')
  expect(button()).toBeUndefined()
})
