// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { tick } from 'svelte'
import { escapeIsInner } from '@gladoffice/ui/popover-dismiss'
import { typedUnit } from './typed-unit'

afterEach(() => document.body.replaceChildren())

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

it('a cleared field stays empty after text that is no value', async () => {
  const field = document.body.appendChild(document.createElement('input'))
  field.value = '40'
  const detach = typedUnit('px')(field)
  field.focus()
  const change = async (text: string) => {
    field.value = text
    field.dispatchEvent(new Event('change', { bubbles: true }))
    await tick()
  }
  await change('')
  await change('wide')
  expect(field.value).toBe('')
  detach()
})
