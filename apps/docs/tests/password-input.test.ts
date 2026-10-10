// SPDX-License-Identifier: Apache-2.0
import { flushSync } from 'svelte'
import { expect, it, vi } from 'vitest'
import PasswordInput from '../src/web-svelte/PasswordInput.svelte'
import { renderNative } from './helpers/native-component'

vi.mock('react', () => {
  throw new Error('Native password input must not import React')
})
it('PasswordInput retains its native keyboard event and focus contract', async () => {
  const target = document.body.appendChild(document.createElement('div'))
  const onChange = vi.fn()
  const bubbled = vi.fn()
  document.body.addEventListener('keydown', bubbled)
  let sent!: KeyboardEvent
  const onKeyDown = vi.fn<(event: KeyboardEvent) => void>((event) => {
    expect(event.currentTarget).toBe(target.querySelector('input'))
    expect(event.key).toBe('Enter')
    expect(event).toBeInstanceOf(KeyboardEvent)
    expect(event).toBe(sent)
    event.preventDefault()
    event.stopPropagation()
    expect(event.defaultPrevented).toBe(true)
    expect(event.cancelBubble).toBe(true)
  })
  const view = renderNative(
    PasswordInput,
    { value: 'secret', onChange, onKeyDown, autoFocus: true, disabled: false, lang: 'en' },
    target,
  )
  try {
    const input = target.querySelector<HTMLInputElement>('input')!
    expect(document.activeElement).toBe(input)
    sent = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    flushSync(() => input.dispatchEvent(sent))
    expect(onKeyDown).toHaveBeenCalledOnce()
    expect(sent.defaultPrevented).toBe(true)
    expect(bubbled).not.toHaveBeenCalled()
  } finally {
    document.body.removeEventListener('keydown', bubbled)
    await view.unmount()
  }
})
