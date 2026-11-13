// SPDX-License-Identifier: Apache-2.0
import { IS_MAC } from '@gladoffice/i18n'

/** Modifier names in the dictionaries' shortcut labels, and their macOS glyphs. */
const MAC_MODIFIERS: Record<string, string> = {
  Shift: '⇧',
  Umschalt: '⇧',
  Mayús: '⇧',
  Maiusc: '⇧',
  Alt: '⌥',
}
/** Apple's order of modifier glyphs, before the key. */
const MAC_ORDER = '⌃⌥⇧⌘'

/**
 * A dictionary's shortcut label ("Ctrl/Cmd+Shift+Z", "Strg/Cmd + Mausrad") with the
 * platform's own modifier, as the shared File menu shows it (docs/spec/svg-editor.md,
 * Shortcut labels): "Ctrl+Shift+Z" on Windows and Linux, "⇧⌘Z" on macOS.
 */
export function platformKeys(label: string, mac = IS_MAC): string {
  if (!mac) return label.replace(/([\p{L}]+)\/Cmd/gu, '$1')
  return label
    .replace(/[\p{L}]+\/Cmd/gu, '⌘')
    .replace(/⌘((?:\+[^\s+/]+)+)/g, (chord, rest: string) => {
      const parts = rest.slice(1).split('+')
      const key = parts.pop()!
      const glyphs = parts.map((part) => MAC_MODIFIERS[part])
      if (glyphs.some((glyph) => !glyph)) return chord
      return [...glyphs, '⌘']
        .sort((a, b) => MAC_ORDER.indexOf(a!) - MAC_ORDER.indexOf(b!))
        .join('')
        .concat(key)
    })
}
