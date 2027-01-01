// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The shared menu button (docs/spec/music-library.md, Download): a button that opens a menu of
// commands, run with the mouse or the keyboard.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import MenuButton from '../src/svelte/MenuButton.svelte'

let host: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (host) await unmount(host)
  host = undefined
  document.body.replaceChildren()
})

it('a menu opened with the mouse marks no row where a press focuses no button (Safari)', () => {
  host = mount(MenuButton, {
    target: document.body,
    props: { label: 'Download', items: [{ label: 'One (.a)', run: () => {} }] },
  })
  flushSync()
  const button = document.querySelector<HTMLButtonElement>('button')!
  const focus = vi.spyOn(HTMLElement.prototype, 'focus')
  button.click()
  flushSync()
  expect(document.activeElement).toBe(document.querySelector('[role="menuitem"]'))
  expect(focus).toHaveBeenLastCalledWith({ focusVisible: false })
  button.click()
  flushSync()
  // from the keyboard the button has the focus: the browser marks the row
  button.focus()
  button.click()
  flushSync()
  expect(document.activeElement).toBe(document.querySelector('[role="menuitem"]'))
  expect(focus).toHaveBeenLastCalledWith(undefined)
  focus.mockRestore()
})

it('an icon stands for the text, which still names the button, and a note belongs to the menu', () => {
  host = mount(MenuButton, {
    target: document.body,
    props: {
      label: 'More',
      icon: [['path', { d: 'M0 0' }]],
      note: 'Drafts can be read.',
      items: [{ label: 'One', run: () => {} }],
    },
  })
  flushSync()
  const button = document.querySelector<HTMLButtonElement>('button')!
  expect(button.textContent).toBe('')
  expect(button.getAttribute('aria-label')).toBe('More')
  button.click()
  flushSync()
  const about = document.querySelector('[role="menu"]')!.getAttribute('aria-describedby')!
  expect(document.getElementById(about)!.textContent).toBe('Drafts can be read.')
})

const key = (target: Element, name: string) => {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })
  target.dispatchEvent(event)
  flushSync()
  return event
}

it('the menu button opens with the keyboard, moves through its rows and gives the focus back on Escape', () => {
  const first = vi.fn()
  const second = vi.fn()
  const outer = vi.fn()
  document.addEventListener('keydown', outer)
  host = mount(MenuButton, {
    target: document.body,
    props: {
      label: 'Download',
      title: 'Download Air',
      className: 'my-download',
      items: [
        { label: 'One (.a)', command: 'one', run: first },
        { label: 'Two (.b)', command: 'two', run: second },
      ],
    },
  })
  flushSync()
  const button = document.querySelector<HTMLButtonElement>('button.my-download')!
  expect(button.textContent).toContain('Download')
  expect(button.title).toBe('Download Air')
  expect(button.getAttribute('aria-haspopup')).toBe('menu')
  expect(button.getAttribute('aria-expanded')).toBe('false')
  expect(document.querySelector('[role="menu"]')).toBeNull()

  // ↓ opens it with the first row focused; ↓, ↑, End and Home move
  button.focus()
  key(button, 'ArrowDown')
  const menu = document.querySelector<HTMLElement>('.gladoffice-menu[role="menu"]')!
  expect(menu.getAttribute('aria-label')).toBe('Download')
  const rows = [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
  expect(rows.map((row) => row.textContent?.trim())).toEqual(['One (.a)', 'Two (.b)'])
  expect(document.activeElement).toBe(rows[0])
  key(rows[0]!, 'ArrowDown')
  expect(document.activeElement).toBe(rows[1])
  key(rows[1]!, 'ArrowDown')
  expect(document.activeElement).toBe(rows[0])
  key(rows[0]!, 'End')
  expect(document.activeElement).toBe(rows[1])
  key(rows[1]!, 'Home')
  expect(document.activeElement).toBe(rows[0])

  // Escape closes the menu only: what holds the button (a dialog) never sees it
  const escape = key(rows[0]!, 'Escape')
  expect(escape.defaultPrevented).toBe(true)
  expect(outer).not.toHaveBeenCalledWith(expect.objectContaining({ key: 'Escape' }))
  expect(document.querySelector('[role="menu"]')).toBeNull()
  expect(document.activeElement).toBe(button)
  expect(button.getAttribute('aria-expanded')).toBe('false')

  // a click (Enter and Space are a button's click) opens it focused too; a row runs once
  button.click()
  flushSync()
  const again = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
  expect(document.activeElement).toBe(again[0])
  again[1]!.click()
  flushSync()
  expect(second).toHaveBeenCalledOnce()
  expect(first).not.toHaveBeenCalled()
  expect(document.querySelector('[role="menu"]')).toBeNull()

  // a press outside closes it
  button.click()
  flushSync()
  document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  flushSync()
  expect(document.querySelector('[role="menu"]')).toBeNull()
  document.removeEventListener('keydown', outer)
})
