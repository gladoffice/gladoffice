// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// F6 between the top bar and the open editor (docs/spec/accessibility.md, Keyboard › No trap):
// the keys every editor's Keyboard shortcuts list shows are the keys the shell binds, and every
// editor with a list shows them.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { platformShortcuts } from '@gladoffice/i18n'
import { focusStatusBar, isRegionKey, REGION_KEYS } from '../src/region-keys'

const root = resolve(__dirname, '../../..')
const read = (path: string) => readFileSync(resolve(root, path), 'utf8')

/** each editor's list (editors.md, Keyboard shortcuts button) and the English row name */
const LISTS: [string, string, string][] = [
  ['apps/docs/src/renderer/shortcuts.ts', 'packages/docs-core/src/i18n/app/en.ts', 'appScRegions'],
  [
    'apps/sheets/src/chrome/shortcuts/rows.ts',
    'apps/sheets/src/chrome/shortcuts/locales/en.ts',
    'scRegions',
  ],
  ['apps/pdf/src/app/shortcuts/rows.ts', 'apps/pdf/src/app/shortcuts/locales/en.ts', 'scRegions'],
  ['apps/music/src/ShortcutsList.svelte', 'apps/music/src/late/locales/en.ts', 'regions'],
  ['apps/code/src/shortcut-rows.ts', 'apps/code/src/shortcut-rows.ts', 'regions'],
  ['apps/audio/src/shortcut-rows.ts', 'apps/audio/src/locales/en.ts', 'regions'],
  [
    'apps/svg/src/components/ShortcutsModal/groups.ts',
    'apps/svg/src/i18n/en.ts',
    "'shortcuts.regions'",
  ],
  [
    'packages/artboard/src/components/dialogs/shortcut-groups.ts',
    'packages/artboard/src/i18n/en.ts',
    "'Move between the top bar and the editor'",
  ],
  [
    'packages/image-editor/src/ShortcutsDialog.svelte',
    'packages/image-editor/src/late/locales/en.ts',
    'regions',
  ],
]

/** a key of the list as a key event: ⌃ is the Control key */
const event = (keys: string) =>
  ({
    key: keys.replace('⌃', ''),
    ctrlKey: keys.includes('⌃'),
    altKey: false,
    metaKey: false,
  }) as KeyboardEvent

describe('F6 in the Keyboard shortcuts lists', () => {
  it('the shell binds every key the row shows, and shows them in the system’s names', () => {
    for (const keys of REGION_KEYS) expect(isRegionKey(event(keys)), keys).toBe(true)
    expect(isRegionKey({ ...event('F6'), altKey: true } as KeyboardEvent)).toBe(false)
    expect(REGION_KEYS.map((keys) => platformShortcuts(keys, 'en', false))).toEqual([
      'F6',
      'Ctrl+F6',
    ])
    expect(REGION_KEYS.map((keys) => platformShortcuts(keys, 'en', true))).toEqual(['F6', '⌃F6'])
  })

  it("every editor's shortcuts list has the F6 row", () => {
    for (const [list, dictionary, key] of LISTS) {
      expect(read(list), list).toContain("from '@gladoffice/ui/region-keys'")
      expect(read(dictionary), dictionary).toContain(
        `${key}: 'Move between the top bar and the editor'`,
      )
    }
  })
})

it('F6 stays with the input method', () => {
  expect(isRegionKey({ ...event('F6'), isComposing: true } as KeyboardEvent)).toBe(false)
  expect(isRegionKey({ ...event('⌃F6'), keyCode: 229 } as KeyboardEvent)).toBe(false)
})

describe('Shift+F6 to the status bar', () => {
  afterEach(() => document.body.replaceChildren())
  const press = (key: string) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    document.activeElement!.dispatchEvent(event)
    return event
  }
  const page = () => {
    document.body.innerHTML = `<div id="text" tabindex="0"></div><div data-status-bar>
      <button disabled>Track</button><button id="words">Words</button><input id="zoom"></div>`
  }

  it('goes to the first control that can take the focus, and Escape gives it back', () => {
    page()
    document.getElementById('text')!.focus()
    expect(focusStatusBar(document)).toBe(true)
    expect(document.activeElement?.id).toBe('words')
    document.getElementById('zoom')!.focus()
    expect(press('Escape').defaultPrevented).toBe(true)
    expect(document.activeElement?.id).toBe('text')
    // a bar the focus came to in another way keeps its Escape
    document.getElementById('words')!.focus()
    expect(press('Escape').defaultPrevented).toBe(false)
  })

  it('from a canvas, which has no focus of its own, Escape leaves the bar', () => {
    page()
    expect(focusStatusBar(document)).toBe(true)
    press('Escape')
    expect(document.activeElement).toBe(document.body)
  })

  it('Escape that a control of the bar takes stays there', () => {
    page()
    focusStatusBar(document)
    const zoom = document.getElementById('zoom')!
    zoom.addEventListener('keydown', (event) => event.preventDefault())
    zoom.focus()
    press('Escape')
    expect(document.activeElement).toBe(zoom)
  })

  it('is no stop when the focus is in the bar, or the editor has none', () => {
    page()
    document.getElementById('words')!.focus()
    expect(focusStatusBar(document)).toBe(false)
    document.querySelector('[data-status-bar]')!.remove()
    expect(focusStatusBar(document)).toBe(false)
  })
})
