// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { platformShortcuts } from '@gladoffice/i18n'
import QuickAccess from '../src/QuickAccess.svelte'
import { loadFileMenuStrings } from '../src/strings-file-menu'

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

it('Quick access shows Save Undo and Redo with their shortcuts', async () => {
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
  await loadFileMenuStrings('de')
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

it('every editor with quick access passes command search', () => {
  // docs/spec/command-search.md, The button: every editor's QuickAccess gets `search`; 3D is
  // off in Alpha (FEATURE_3D) and has no search yet
  const repo = join(import.meta.dirname, '../../..')
  const drawers: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('.'))
        continue
      const path = join(dir, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (entry.name.endsWith('.svelte') && /<QuickAccess\b/.test(readFileSync(path, 'utf8')))
        drawers.push(relative(repo, path))
    }
  }
  for (const root of ['apps', 'packages']) walk(join(repo, root))
  const without = drawers.filter((path) => {
    const source = readFileSync(join(repo, path), 'utf8')
    // the element up to its end (its props hold arrow functions, so not up to the first `>`)
    const element = /<QuickAccess\b[\s\S]*?\/>/.exec(source)?.[0] ?? ''
    return !/\bsearch\b/.test(element)
  })
  expect(drawers.length).toBeGreaterThanOrEqual(10)
  expect(without).toEqual(['apps/scene3d/src/Scene3dEditor.svelte'])
})
