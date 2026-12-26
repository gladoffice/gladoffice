// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import PageNumberFormat from '../src/web-svelte/PageNumberFormat.svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import type { ComponentProps } from 'svelte'

const cleanup: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const dispose of cleanup.splice(0)) await dispose()
})
function dialog() {
  const target = document.body.appendChild(document.createElement('div'))
  const onApply = vi.fn()
  const props = createComponentProps<ComponentProps<typeof PageNumberFormat>>({
    lang: 'en',
    initial: { fmt: 'decimal', start: '3' },
    documentKey: {},
    sectionIndex: 1,
    sectionCount: 3,
    canEdit: true,
    onApply,
    onClose: vi.fn(),
  })
  const instance = mount(PageNumberFormat, { target, props })
  flushSync()
  cleanup.push(async () => {
    await unmount(instance)
    target.remove()
  })
  return {
    target,
    props,
    onApply,
    apply: () => target.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!.click(),
  }
}
it('Docs page-number format exposes every existing number format', () => {
  const { target, onApply, apply } = dialog()
  const formats = [
    'decimal',
    'numberInDash',
    'lowerLetter',
    'upperLetter',
    'lowerRoman',
    'upperRoman',
    'chineseCounting',
  ]
  for (const [index, fmt] of formats.entries()) {
    target.querySelector<HTMLButtonElement>('[aria-haspopup="listbox"]')!.click()
    flushSync()
    const options = target.querySelectorAll<HTMLElement>('[role="option"]')
    expect(options.length).toBe(7)
    options[index].click()
    flushSync()
    apply()
    if (fmt === 'decimal') expect(onApply).not.toHaveBeenCalled()
    else expect(onApply).toHaveBeenLastCalledWith({ fmt, start: '3' })
  }
})
it('Docs page-number format applies continue and restart without changing draft on language switch', () => {
  const { target, props, onApply, apply } = dialog()
  const input = target.querySelector('input')!
  input.value = '7'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
  input.focus()
  flushSync(() => {
    props.lang = 'fr'
  })
  expect(input.value).toBe('7')
  expect(document.activeElement).toBe(input)
  apply()
  expect(onApply).toHaveBeenLastCalledWith({ fmt: 'decimal', start: '7' })
  input.value = ''
  input.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
  apply()
  expect(onApply).toHaveBeenLastCalledWith({ fmt: 'decimal', start: '' })
})
it('Docs page-number format rejects invalid starts and stale document or section ownership', () => {
  const { target, props, onApply, apply } = dialog()
  const input = target.querySelector('input')!
  for (const value of ['-1', '1.5']) {
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    apply()
    expect(onApply).not.toHaveBeenCalled()
  }
  input.value = '5'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync(() => {
    props.canEdit = false
  })
  apply()
  expect(onApply).not.toHaveBeenCalled()
  flushSync(() => {
    props.canEdit = true
    props.sectionIndex = 2
  })
  apply()
  expect(onApply).not.toHaveBeenCalled()
  flushSync(() => {
    props.sectionIndex = 1
    props.documentKey = {}
  })
  apply()
  expect(onApply).not.toHaveBeenCalled()
})
it('Docs page-number format names the error of an invalid start, and only while it shows', () => {
  const { target } = dialog()
  const input = target.querySelector('input')!
  expect(input.getAttribute('aria-invalid')).not.toBe('true')
  expect(input.hasAttribute('aria-describedby')).toBe(false)
  input.value = '1.5'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
  expect(input.getAttribute('aria-invalid')).toBe('true')
  expect(
    document.getElementById(input.getAttribute('aria-describedby')!)?.textContent?.trim(),
  ).toBe('Enter a whole number, or leave it blank to continue')
  input.value = '3'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
  expect(input.getAttribute('aria-invalid')).not.toBe('true')
  expect(input.hasAttribute('aria-describedby')).toBe(false)
})
