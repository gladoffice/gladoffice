// SPDX-License-Identifier: Apache-2.0
// Shortcut labels (docs/spec/svg-editor.md, Shortcut labels).
import { describe, expect, it } from 'vitest'
import { platformKeys } from './platform-keys'

describe('platformKeys', () => {
  it('shortcut labels show Ctrl or ⌘ for the platform', () => {
    expect(platformKeys('Ctrl/Cmd+Z', false)).toBe('Ctrl+Z')
    expect(platformKeys('Strg/Cmd+Umschalt+Z', false)).toBe('Strg+Umschalt+Z')
    expect(platformKeys('Ctrl/Cmd + wheel', false)).toBe('Ctrl + wheel')
    expect(platformKeys('Shift+A', false)).toBe('Shift+A')

    expect(platformKeys('Ctrl/Cmd+Z', true)).toBe('⌘Z')
    expect(platformKeys('Ctrl/Cmd+Shift+Z', true)).toBe('⇧⌘Z')
    expect(platformKeys('Strg/Cmd+Umschalt+Z', true)).toBe('⇧⌘Z')
    expect(platformKeys('Ctrl/Cmd+Shift+]', true)).toBe('⇧⌘]')
    expect(platformKeys('Ctrl/Cmd+-', true)).toBe('⌘-')
    expect(platformKeys('Ctrl/Cmd+Z / Backspace', true)).toBe('⌘Z / Backspace')
    expect(platformKeys('Ctrl/Cmd + wheel', true)).toBe('⌘ + wheel')
    expect(platformKeys('Shift+A', true)).toBe('Shift+A')
  })
})
