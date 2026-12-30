// SPDX-License-Identifier: Apache-2.0
// What the quick-access group needs for its Search commands button in every first open
// (docs/spec/command-search.md, The button and Keys); the search itself loads on use.
import { IS_MAC } from '@gladoffice/i18n'
import { isComposing } from '../composing'

/**
 * The button's icon, GladOffice's own drawing (owner, 2026-11-20): a magnifier whose lens
 * holds two short lines, the rows of a menu, drawn the way lucide draws (24 × 24, stroke 2,
 * round caps and joins) for `Icon.svelte`.
 */
export const CommandSearchIcon: [string, Record<string, string>][] = [
  ['circle', { cx: '10.5', cy: '10.5', r: '7.5' }],
  ['path', { d: 'm21 21-5.2-5.2M7.5 8.25h6M7.5 12.75h4' }],
]

/**
 * The key, in Mac notation for `platformShortcuts`: Alt+Q on Windows and Linux (Office's), ⌃⌘U
 * on macOS (Office for Mac's), where ⌥Q types a character, ⌘Q quits, ⌃Q is Docs' Clear
 * paragraph formatting and ⌃⌥Q is VoiceOver's.
 */
export const COMMAND_SEARCH_KEYS = IS_MAC ? '⌃⌘U' : '⌥Q'

/**
 * Holds back from the document what is typed (letters and Backspace) until the search's field
 * has the focus, which waits for its code and strings on a first open: the returned function
 * stops it and gives the text (docs/spec/command-search.md, The popover).
 */
export function holdTyping(target: Window): () => string {
  let text = ''
  const hold = (event: KeyboardEvent) => {
    // a shortcut is no letter (the search's own Alt+Q repeats while it is held down), but
    // AltGr's (Ctrl+Alt on Windows) and macOS's ⌥ are
    const chord = event.ctrlKey || (event.altKey && !IS_MAC)
    const shortcut = (chord && !event.getModifierState?.('AltGraph')) || event.metaKey
    if (isComposing(event) || shortcut) return
    if (event.key === 'Backspace') text = [...text].slice(0, -1).join('')
    else if ([...event.key].length === 1) text += event.key
    else return
    event.preventDefault()
    event.stopPropagation()
  }
  target.addEventListener('keydown', hold, true)
  return () => {
    target.removeEventListener('keydown', hold, true)
    return text
  }
}

/**
 * Whether a key press is the search's key: a plain Alt+Q by its physical key (AltGr, which
 * types, reports Ctrl+Alt on Windows and AltGraph on Linux), or ⌃⌘U on macOS.
 */
export function isCommandSearchKey(event: KeyboardEvent, mac = IS_MAC): boolean {
  if (isComposing(event) || event.shiftKey || event.getModifierState?.('AltGraph')) return false
  return mac
    ? event.ctrlKey && event.metaKey && !event.altKey && event.code === 'KeyU'
    : event.altKey && !event.ctrlKey && !event.metaKey && event.code === 'KeyQ'
}
