// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { escapeIsInner } from '@gladoffice/ui/popover-dismiss'
import { typedUnit } from './typed-unit'

afterEach(() => document.body.replaceChildren())

const typeInto = (field: HTMLInputElement, text: string) => {
  field.dispatchEvent(new InputEvent('beforeinput', { bubbles: true }))
  field.value = text
  field.dispatchEvent(new Event('input', { bubbles: true }))
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
}

it('text that is no value goes back to what an emptied field was left with', () => {
  const field = document.body.appendChild(document.createElement('input'))
  field.value = '50'
  const detach = typedUnit('%', true)(field)
  field.focus()
  typeInto(field, '')
  typeInto(field, 'abc')
  expect(field.value).toBe('')
  // the field's handler refused the empty text and put the value back
  typeInto(field, '20')
  typeInto(field, '')
  field.value = '20'
  typeInto(field, 'abc')
  expect(field.value).toBe('20')
  detach()
})

// docs/spec/shell.md, When a typed value applies; the presses: e2e/web/typed-fields.spec.ts
it('Escape drops typed text before a popover around the field sees the key', () => {
  const field = document.body.appendChild(document.createElement('input'))
  field.value = '2'
  const detach = typedUnit('s')(field)
  const inner: boolean[] = []
  const outer = vi.fn()
  const popover = (event: Event) => void inner.push(escapeIsInner(event))
  window.addEventListener('keydown', popover, true)
  window.addEventListener('keydown', outer)
  const escape = () =>
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  field.focus()
  field.value = '500ms'
  field.dispatchEvent(new Event('input', { bubbles: true }))
  escape()
  expect(field.value).toBe('2')
  expect(outer).not.toHaveBeenCalled()
  // nothing waits any more: the next one is the popover's
  escape()
  expect(outer).toHaveBeenCalledOnce()
  expect(inner).toEqual([true, false])
  window.removeEventListener('keydown', popover, true)
  window.removeEventListener('keydown', outer)
  detach()
})
