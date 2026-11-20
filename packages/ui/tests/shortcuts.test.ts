// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Keyboard shortcuts button and list every editor shares (docs/spec/editors.md, Keyboard
// shortcuts button).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import ShortcutsButton from '../src/svelte/ShortcutsButton.svelte'
import ShortcutsDialog from '../src/svelte/ShortcutsDialog.svelte'

beforeAll(() => {
  // jsdom has <dialog> but not its modal methods
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open')
    this.dispatchEvent(new Event('close'))
  }
})

let host: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (host) await unmount(host)
  host = undefined
  document.body.replaceChildren()
})

const groups = [
  {
    title: 'Edit',
    rows: [
      { label: 'Undo', keys: ['Ctrl+Z'] },
      { label: 'Redo', keys: ['Ctrl+Shift+Z', 'Ctrl+Y'] },
    ],
  },
  { title: 'View', rows: [{ label: 'Zoom in', keys: ['Ctrl+='] }] },
]

it('the shortcuts button names the list and its key', () => {
  const onclick = vi.fn()
  host = mount(ShortcutsButton, {
    target: document.body,
    props: { label: 'Keyboard shortcuts', onclick },
  })
  const button = document.querySelector<HTMLButtonElement>('[data-shortcuts-button]')!
  expect(button.getAttribute('aria-label')).toBe('Keyboard shortcuts')
  expect(button.title).toBe('Keyboard shortcuts (?)')
  expect(button.classList.contains('gladoffice-shortcuts-button')).toBe(true)
  expect(button.querySelector('svg')).not.toBeNull()
  button.click()
  expect(onclick).toHaveBeenCalledOnce()
})

it('the shortcuts button shows another key in its tooltip', () => {
  host = mount(ShortcutsButton, {
    target: document.body,
    props: { label: 'Keyboard Shortcuts', keys: 'Ctrl+/', onclick: () => {} },
  })
  expect(document.querySelector<HTMLButtonElement>('[data-shortcuts-button]')!.title).toBe(
    'Keyboard Shortcuts (Ctrl+/)',
  )
})

it('the shortcuts button with no key shows its name alone', () => {
  host = mount(ShortcutsButton, {
    target: document.body,
    props: { label: 'Keyboard shortcuts', keys: '', onclick: () => {} },
  })
  expect(document.querySelector<HTMLButtonElement>('[data-shortcuts-button]')!.title).toBe(
    'Keyboard shortcuts',
  )
})

it("the shortcuts dialog shows each group's rows with their keys", () => {
  host = mount(ShortcutsDialog, {
    target: document.body,
    props: {
      title: 'Keyboard shortcuts',
      closeLabel: 'Close',
      groups,
      note: 'A note',
      onClose: () => {},
    },
  })
  flushSync()
  const dialog = document.querySelector<HTMLDialogElement>('[data-shortcuts-dialog]')!
  expect(dialog.open).toBe(true)
  expect(dialog.querySelector('h2')!.textContent).toBe('Keyboard shortcuts')
  expect([...dialog.querySelectorAll('h3')].map((h) => h.textContent)).toEqual(['Edit', 'View'])
  const redo = dialog.querySelectorAll('.shortcuts-row')[1]!
  expect(redo.querySelector('dt')!.textContent).toBe('Redo')
  expect([...redo.querySelectorAll('kbd')].map((k) => k.textContent)).toEqual([
    'Ctrl+Shift+Z',
    'Ctrl+Y',
  ])
  expect(dialog.querySelector('.shortcuts-note')!.textContent).toBe('A note')
  expect(dialog.querySelector('input')).toBeNull()
})

it('the shortcuts dialog filters rows by name or keys', () => {
  host = mount(ShortcutsDialog, {
    target: document.body,
    props: {
      title: 'Keyboard shortcuts',
      closeLabel: 'Close',
      groups,
      filter: { label: 'Filter', empty: 'No shortcuts' },
      onClose: () => {},
    },
  })
  flushSync()
  const input = document.querySelector<HTMLInputElement>('[data-shortcuts-dialog] input')!
  input.value = 'ctrl+y'
  input.dispatchEvent(new Event('input'))
  flushSync()
  expect([...document.querySelectorAll('dt')].map((d) => d.textContent)).toEqual(['Redo'])
  input.value = 'zoom'
  input.dispatchEvent(new Event('input'))
  flushSync()
  expect([...document.querySelectorAll('dt')].map((d) => d.textContent)).toEqual(['Zoom in'])
  input.value = 'nothing like this'
  input.dispatchEvent(new Event('input'))
  flushSync()
  expect(document.querySelectorAll('dt')).toHaveLength(0)
  expect(document.querySelector('.shortcuts-note')!.textContent).toBe('No shortcuts')
})

it('the shortcuts dialog closes from its close button and Escape', () => {
  const onClose = vi.fn()
  host = mount(ShortcutsDialog, {
    target: document.body,
    props: { title: 'Keyboard shortcuts', closeLabel: 'Close', groups, onClose },
  })
  flushSync()
  const dialog = document.querySelector<HTMLDialogElement>('[data-shortcuts-dialog]')!
  dialog.querySelector<HTMLButtonElement>('[data-close]')!.click()
  expect(onClose).toHaveBeenCalledTimes(1)
  dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  expect(onClose).toHaveBeenCalledTimes(2)
})
