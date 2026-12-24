// SPDX-License-Identifier: Apache-2.0
// docs/spec/desktop-electron.md, Permissions: a menu's Paste reads the clipboard.
import { expect, it } from 'vitest'
import { MenuPaste, isPasteClick } from './menu-paste'

const on = (command: string | null, isTrusted = true) => ({
  isTrusted,
  target: { closest: () => (command === null ? null : { getAttribute: () => command }) },
})

it("only the person's own click on a menu's Paste counts", () => {
  for (const command of [
    'canvas.paste',
    'svg.edit.paste',
    'home.paste',
    'ribbon.menu:appPasteSpecial/paste-special:value',
    'univer.command.paste',
    'sheet.command.paste-besides-border',
  ])
    expect(isPasteClick(on(command)), command).toBe(true)
  // a page script's click() or dispatched event
  expect(isPasteClick(on('canvas.paste', false))).toBe(false)
  for (const command of [
    'svg.edit.copy',
    'home.paste-menu',
    'ribbon.menu:appPasteSpecial',
    '',
    null,
  ])
    expect(isPasteClick(on(command)), String(command)).toBe(false)
  expect(isPasteClick({ isTrusted: true, target: null })).toBe(false)
})

it('one read for each click, soon after it, in the focused window of the app', () => {
  const paste = new MenuPaste()
  const ours = { app: true, focused: true }
  expect(paste.mayRead(ours, 0)).toBe(false)
  paste.click(1_000)
  expect(paste.mayRead(ours, 1_100)).toBe(true)
  expect(paste.mayRead(ours, 1_200)).toBe(false)
  paste.click(2_000)
  expect(paste.mayRead(ours, 60_000)).toBe(false)
  for (const refused of [
    { app: false, focused: true },
    { app: true, focused: false },
  ]) {
    paste.click(70_000)
    expect(paste.mayRead(refused, 70_001)).toBe(false)
  }
})

it('a click counts no more once another page loads', () => {
  const paste = new MenuPaste()
  paste.click(1_000)
  paste.pageLoading()
  expect(paste.mayRead({ app: true, focused: true }, 1_001)).toBe(false)
})
