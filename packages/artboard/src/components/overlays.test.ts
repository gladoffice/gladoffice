// SPDX-License-Identifier: Apache-2.0
// A failed action's toast in Slides and Design (docs/spec/quality.md, Bug reports).
import { afterEach, expect, it, vi } from 'vitest'
import { setEditorErrorHandler } from '@gladoffice/platform/error-report'
import { errorToast, overlays } from './overlays.svelte'

afterEach(() => {
  setEditorErrorHandler(undefined)
  overlays.toast = null
})

it("a failed action's toast offers Copy error details", () => {
  const handler = vi.fn()
  setEditorErrorHandler(handler)
  const error = Object.assign(new Error('Font table missing'), {
    stack: 'Error: Font table\n  at p',
  })
  errorToast('Could not print', error)
  expect(overlays.toast?.message).toBe('Could not print')
  expect(overlays.toast?.action?.label).toBe('Copy error details')
  overlays.toast!.action!.onClick()
  expect(handler).toHaveBeenCalledWith({
    message: 'Font table missing',
    stack: 'Error: Font table\n  at p',
  })
  // a toast without the thrown error reports its message
  errorToast('Could not load template')
  overlays.toast!.action!.onClick()
  expect(handler).toHaveBeenLastCalledWith({ message: 'Could not load template' })
})

it('without a host to take the report, the toast has no action', () => {
  errorToast('Could not print', new Error('x'))
  expect(overlays.toast?.message).toBe('Could not print')
  expect(overlays.toast?.action).toBeUndefined()
})
