// SPDX-License-Identifier: Apache-2.0
// docs/spec/desktop-electron.md, Permissions: a menu's Paste reads the clipboard.
import { expect, it } from 'vitest'
import { MenuPaste, isPasteChoice } from './menu-paste'

/** an element that has these ancestors: each selector `closest` finds, with what it gives */
const within = (found: Record<string, unknown>) =>
  ({ closest: (selector: string) => found[selector] ?? null }) as unknown as EventTarget
const named = (command: string) => ({ getAttribute: () => command })
const on = (command: string | null, isTrusted = true) => ({
  type: 'click',
  isTrusted,
  target: within(command === null ? {} : { '[data-command]': named(command) }),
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
    expect(isPasteChoice(on(command)), command).toBe(true)
  // a page script's click() or dispatched event
  expect(isPasteChoice(on('canvas.paste', false))).toBe(false)
  for (const command of [
    'svg.edit.copy',
    'home.paste-menu',
    'ribbon.menu:appPasteSpecial',
    '',
    null,
  ])
    expect(isPasteChoice(on(command)), String(command)).toBe(false)
  expect(isPasteChoice({ type: 'click', isTrusted: true, target: null })).toBe(false)
})

it("Run on command search's Paste counts, by its button and by Shift+Enter in the field", () => {
  const run = (command: string) => within({ '[data-search-id]': named(command) })
  const button = (command: string) => within({ '.gladoffice-command-search-run': run(command) })
  // the active row's Run button, by the selector the list marks it with
  const field = (active: unknown) =>
    within({
      '.gladoffice-command-search': {
        querySelector: (selector: string) =>
          selector === '.is-active .gladoffice-command-search-run' ? active : run('home.copy'),
      },
    })
  const key = { type: 'keydown', key: 'Enter', shiftKey: true, isTrusted: true }
  expect(isPasteChoice({ type: 'click', isTrusted: true, target: button('home.paste') })).toBe(true)
  expect(isPasteChoice({ ...key, target: field(run('home.paste')) })).toBe(true)
  // a script's event, another command, a row without Run, and Enter alone, which only shows it
  expect(isPasteChoice({ ...key, isTrusted: false, target: field(run('home.paste')) })).toBe(false)
  expect(isPasteChoice({ ...key, target: field(run('home.copy')) })).toBe(false)
  expect(isPasteChoice({ ...key, target: field(null) })).toBe(false)
  expect(isPasteChoice({ ...key, shiftKey: false, target: field(run('home.paste')) })).toBe(false)
  // the key on a Paste button itself: the click it makes counts, not the key
  expect(isPasteChoice({ ...key, target: on('home.paste').target })).toBe(false)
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
