// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The shell's own keys (docs/spec/shell.md, Keyboard shortcuts): Ctrl/⌘+O opens, +S saves,
// +Shift+S saves as, +P asks the active editor to print, +K opens the palette and, in the
// app only, +N makes a new document like the active one.
import { beforeEach, expect, it, vi } from 'vitest'

const f = vi.hoisted(() => ({
  tab: undefined as undefined | { id: string; send: ReturnType<typeof vi.fn> },
  platform: { app: undefined as string | undefined },
  ui: { paletteOpen: false },
}))
vi.mock('@gladoffice/platform', () => ({ platform: f.platform }))
vi.mock('../src/lib/ui.svelte', () => ({ ui: f.ui }))
vi.mock('../src/lib/workspace.svelte', () => ({
  activeTab: () => f.tab,
  openFiles: vi.fn(async () => {}),
  requestSave: vi.fn(),
  fileMenuNew: vi.fn(async () => {}),
}))

import { shellKeydown } from '../src/shell-keys'
import { fileMenuNew, openFiles, requestSave } from '../src/lib/workspace.svelte'

const press = (key: string, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', { key, ctrlKey: true, cancelable: true, ...init })
  shellKeydown(event)
  return event
}

beforeEach(() => {
  vi.clearAllMocks()
  f.tab = { id: 'report', send: vi.fn() }
  f.platform.app = undefined
  f.ui.paletteOpen = false
})

it('Ctrl+O and Command+O ask for a file, also on Home', () => {
  f.tab = undefined
  expect(press('o').defaultPrevented).toBe(true)
  press('O', { ctrlKey: false, metaKey: true })
  expect(openFiles).toHaveBeenCalledTimes(2)
  expect(openFiles).toHaveBeenCalledWith()
})

it('Ctrl+S saves the active tab and Ctrl+Shift+S saves it as', () => {
  expect(press('s').defaultPrevented).toBe(true)
  expect(requestSave).toHaveBeenLastCalledWith(f.tab, false)
  press('S', { shiftKey: true })
  expect(requestSave).toHaveBeenLastCalledWith(f.tab, true)
  // Home has nothing to save: the browser keeps the key
  f.tab = undefined
  expect(press('s').defaultPrevented).toBe(false)
  expect(requestSave).toHaveBeenCalledTimes(2)
})

it('Ctrl+P asks the active editor to print', () => {
  press('p')
  expect(f.tab!.send).toHaveBeenCalledWith({ type: 'print' })
  press('p', { shiftKey: true })
  expect(f.tab!.send).toHaveBeenCalledTimes(1)
})

it('Ctrl+S, Ctrl+O and Ctrl+P work on a layout without Latin letters, by the letter on Dvorak', () => {
  // Russian, Greek, Arabic and Hebrew S
  for (const key of ['ы', 'σ', 'س', 'ד'])
    expect(press(key, { code: 'KeyS' }).defaultPrevented).toBe(true)
  expect(requestSave).toHaveBeenCalledTimes(4)
  press('щ', { code: 'KeyO' })
  expect(openFiles).toHaveBeenCalledTimes(1)
  press('з', { code: 'KeyP' })
  expect(f.tab!.send).toHaveBeenCalledWith({ type: 'print' })
  // Dvorak's O is on the S key
  press('o', { code: 'KeyS' })
  expect(openFiles).toHaveBeenCalledTimes(2)
  expect(requestSave).toHaveBeenCalledTimes(4)
})

it('Ctrl+O, P and S of an input method that converts leave the shell alone', () => {
  for (const code of ['KeyO', 'KeyP', 'KeyS', 'KeyK'])
    expect(press('Process', { code, isComposing: true }).defaultPrevented).toBe(false)
  expect(openFiles).not.toHaveBeenCalled()
  expect(requestSave).not.toHaveBeenCalled()
  expect(f.tab!.send).not.toHaveBeenCalled()
  expect(f.ui.paletteOpen).toBe(false)
})

it('Ctrl+K toggles the command palette', () => {
  press('k')
  expect(f.ui.paletteOpen).toBe(true)
  press('k')
  expect(f.ui.paletteOpen).toBe(false)
})

it('Ctrl+N makes a new document only in the app', () => {
  expect(press('n').defaultPrevented).toBe(false)
  expect(fileMenuNew).not.toHaveBeenCalled()
  f.platform.app = 'desktop'
  expect(press('n').defaultPrevented).toBe(true)
  expect(fileMenuNew).toHaveBeenCalledWith(f.tab, false)
})

it('a key an editor handled, Alt, or no Ctrl or Command leaves the shell alone', () => {
  const handled = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true })
  handled.preventDefault()
  shellKeydown(handled)
  press('s', { altKey: true })
  press('s', { ctrlKey: false })
  expect(requestSave).not.toHaveBeenCalled()
})
