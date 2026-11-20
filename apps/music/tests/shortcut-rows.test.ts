// SPDX-License-Identifier: Apache-2.0
// The Keyboard shortcuts list's rows from the one translated summary (docs/spec/music/editor.md,
// Keyboard; docs/spec/editors.md, Keyboard shortcuts button).
import { expect, it } from 'vitest'
import { shortcutRows } from '../src/shortcut-rows'
import { en } from '../src/strings'

const locales = import.meta.glob<{ default: { keyboardShortcuts?: string } }>('../src/i18n/*.ts', {
  eager: true,
})

it('the shortcut summary splits into keys and names in every language', () => {
  const english = shortcutRows(en.keyboardShortcuts)
  expect(english[0]).toEqual({ label: 'write a note', keys: ['A–G'] })
  expect(english.at(-1)).toEqual({ label: 'play or pause', keys: ['Space'] })
  for (const [path, { default: strings }] of Object.entries(locales)) {
    const rows = shortcutRows(strings.keyboardShortcuts ?? en.keyboardShortcuts)
    expect(rows, path).toHaveLength(english.length)
    for (const row of rows) {
      expect(row.keys, path).toHaveLength(1)
      expect(row.keys[0], path).not.toBe('')
      expect(row.label, path).not.toBe('')
    }
  }
})
