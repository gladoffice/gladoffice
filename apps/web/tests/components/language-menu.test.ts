// SPDX-License-Identifier: Apache-2.0
// The language menu from the keyboard (docs/spec/shell.md, Language menu): keyboard
// focus opens it, and Enter on its button toggles it.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fireEvent } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'
import { LANGS } from '@gladoffice/i18n'

const change = vi.hoisted(() => vi.fn(async () => {}))
const { default: LanguageMenu } = await import('../../src/components/LanguageMenu.svelte')

let component: ReturnType<typeof mount> | undefined
let button: HTMLButtonElement
let outside: HTMLButtonElement
beforeEach(() => {
  outside = document.createElement('button')
  document.body.append(outside)
  const target = document.createElement('div')
  document.body.append(target)
  component = mount(LanguageMenu, {
    target,
    props: {
      lang: 'en',
      languages: LANGS.map((code) => ({ code, href: '#/home' })),
      label: 'Language',
      onChoose: change,
    },
  })
  flushSync()
  button = target.querySelector<HTMLButtonElement>('#language-button')!
})
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
})

/** Enter on a focused button: a key press, then the click it causes (detail 0). */
function enter(element: HTMLElement) {
  fireEvent.keyDown(element, { key: 'Enter' })
  fireEvent.click(element, { detail: 0 })
  flushSync()
}
const expanded = () => button.getAttribute('aria-expanded')

it('the closed language popup stays mounted and inert for its exit transition', () => {
  const popup = document.querySelector<HTMLElement>('.language-list')!
  expect(popup).not.toBeNull()
  expect(popup.hidden).toBe(true)
  expect(popup.inert).toBe(true)
  enter(button)
  expect(popup.hidden).toBe(false)
  expect(popup.inert).toBe(false)
  fireEvent.keyDown(button, { key: 'Escape' })
  flushSync()
  expect(document.querySelector('.language-list')).toBe(popup)
  expect(popup.hidden).toBe(true)
  expect(popup.inert).toBe(true)
  expect(expanded()).toBe('false')
})

it('the language menu opens on keyboard focus and Enter toggles it closed and open', () => {
  outside.focus()
  fireEvent.keyDown(outside, { key: 'Tab' })
  button.focus()
  flushSync()
  expect(expanded()).toBe('true')
  // focus stays on the button, so Tab moves on past the menu
  expect(document.activeElement).toBe(button)
  enter(button)
  expect(expanded()).toBe('false')
  enter(button)
  expect(expanded()).toBe('true')
})

it('the language menu does not open when a pointer press focuses its button', () => {
  fireEvent.pointerDown(button, { pointerType: 'touch' })
  button.focus()
  flushSync()
  expect(expanded()).toBe('false')
})

it('choosing a language from the keyboard closes the menu and keeps it closed', async () => {
  fireEvent.keyDown(outside, { key: 'Tab' })
  button.focus()
  flushSync()
  fireEvent.keyDown(button, { key: 'ArrowDown' })
  flushSync()
  await vi.waitFor(() => expect(document.activeElement?.getAttribute('role')).toBe('menuitemradio'))
  const item = document.activeElement as HTMLElement
  enter(item)
  await vi.waitFor(() => expect(change).toHaveBeenCalled())
  expect(document.activeElement).toBe(button)
  expect(expanded()).toBe('false')
})

it('a press on an item that takes no focus keeps the menu open (Safari)', () => {
  fireEvent.keyDown(outside, { key: 'Tab' })
  button.focus()
  flushSync()
  expect(expanded()).toBe('true')
  const item = document.querySelector<HTMLElement>('.language-list [role="menuitemradio"]')!
  // Safari focuses no button on a press: the focus leaves for nothing
  fireEvent.pointerDown(item, { pointerType: 'mouse' })
  button.blur()
  flushSync()
  expect(expanded()).toBe('true')
  // focus moving to an element outside still closes it
  button.focus()
  outside.focus()
  flushSync()
  expect(expanded()).toBe('false')
})

it('focus moving into an editor frame closes the menu', async () => {
  const frame = document.body.appendChild(document.createElement('iframe'))
  try {
    fireEvent.keyDown(outside, { key: 'Tab' })
    button.focus()
    flushSync()
    expect(expanded()).toBe('true')
    // Chromium and WebKit report focus going into a frame as focus moving to nothing, and the
    // frame is the active element once the move is done (jsdom names the frame, so both are
    // set by hand)
    const active = vi.spyOn(document, 'activeElement', 'get').mockReturnValue(frame)
    try {
      fireEvent.focusOut(button, { relatedTarget: null })
      await vi.waitFor(() => expect(expanded()).toBe('false'))
    } finally {
      active.mockRestore()
    }
  } finally {
    frame.remove()
  }
})
