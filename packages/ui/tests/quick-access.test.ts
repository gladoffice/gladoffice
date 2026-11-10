// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { platformShortcuts } from '@gladoffice/i18n'
import QuickAccess from '../src/QuickAccess.svelte'

// docs/spec/shell.md, Quick access
const dispose: (() => void)[] = []
afterEach(() => {
  for (const cleanup of dispose.splice(0)) cleanup()
  document.body.replaceChildren()
})

function render(props: Record<string, unknown>) {
  const target = document.body.appendChild(document.createElement('div'))
  const handlers = { onSave: vi.fn(), onUndo: vi.fn(), onRedo: vi.fn() }
  const component = mount(QuickAccess, { target, props: { lang: 'en', ...handlers, ...props } })
  dispose.push(() => void unmount(component))
  flushSync()
  const buttons = [...target.querySelectorAll<HTMLButtonElement>('button')]
  return { target, buttons, ...handlers }
}

it('Quick access shows Save Undo and Redo with their shortcuts', () => {
  const { target, buttons } = render({ canSave: true, canUndo: true, canRedo: true })
  expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['Save', 'Undo', 'Redo'])
  // the tip carries the platform's shortcut, in Save's "Name (shortcut)" form
  const tips = buttons.map((b) => b.title)
  expect(tips[0]).toBe(`Save (${platformShortcuts('⌘S')})`)
  expect(tips[1]).toBe(`Undo (${platformShortcuts('⌘Z')})`)
  expect([`Redo (${platformShortcuts('⇧⌘Z')})`, `Redo (${platformShortcuts('⌘Y')})`]).toContain(
    tips[2],
  )
  // every button draws a lucide glyph
  for (const button of buttons) expect(button.querySelector('svg')).not.toBeNull()
  expect(target.querySelector('.gladoffice-quick-access')?.getAttribute('role')).toBe('group')
  expect(target.querySelector('.gladoffice-quick-access-separator')).not.toBeNull()

  // the editors with ScreenTips put the same text in data-tip instead of the native tooltip
  const tipped = render({ screenTips: true }).buttons[1]!
  expect(tipped.dataset.tip).toBe(`Undo (${platformShortcuts('⌘Z')})`)
  expect(tipped.hasAttribute('title')).toBe(false)

  // the interface language names them
  const german = render({ lang: 'de' }).buttons.map((b) => b.getAttribute('aria-label'))
  expect(german).toEqual(['Speichern', 'Rückgängig', 'Wiederholen'])
  // no divider where nothing follows the group
  const bare = render({ separator: false }).target
  expect(bare.querySelector('.gladoffice-quick-access-separator')).toBeNull()
})

it('Quick access disables what has nothing to do and runs the commands', () => {
  const idle = render({ canSave: false, canUndo: false, canRedo: false })
  expect(idle.buttons.map((b) => b.disabled)).toEqual([true, true, true])

  const busy = render({ canSave: true, canUndo: true, canRedo: false })
  expect(busy.buttons.map((b) => b.disabled)).toEqual([false, false, true])
  busy.buttons[0]!.click()
  busy.buttons[1]!.click()
  expect(busy.onSave).toHaveBeenCalledOnce()
  expect(busy.onUndo).toHaveBeenCalledOnce()
  expect(busy.onRedo).not.toHaveBeenCalled()
  // pressing a button leaves the focus in the document (the caret stays where it was)
  const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
  busy.buttons[1]!.dispatchEvent(press)
  expect(press.defaultPrevented).toBe(true)
})
