// SPDX-License-Identifier: Apache-2.0
// A keydown event from a Keyboard shortcuts list's keys in Mac notation ("⇧⌘Z", "⌥↑", "Esc"),
// as a Windows or Linux keyboard sends it (⌘ is Ctrl), for the tests that check each row of a
// key table against the editor that binds it (docs/spec/editors.md, Keyboard shortcuts button).

const NAMES: Record<string, string> = {
  '←': 'ArrowLeft',
  '→': 'ArrowRight',
  '↑': 'ArrowUp',
  '↓': 'ArrowDown',
  Space: ' ',
  Esc: 'Escape',
}
/** the key codes CodeMirror reads for a character typed with Shift or Ctrl */
const CODES: Record<string, number> = { '/': 191, '[': 219, '\\': 220, ']': 221 }
const SHIFTED: Record<string, string> = { '\\': '|', '/': '?', '[': '{', ']': '}' }

export function keyEvent(keys: string): KeyboardEvent {
  const shiftKey = keys.includes('⇧')
  const ctrlKey = keys.includes('⌘') || keys.includes('⌃')
  const altKey = keys.includes('⌥')
  const base = keys.replace(/[⇧⌘⌃⌥]/gu, '')
  let key = NAMES[base] ?? base
  let keyCode = CODES[key] ?? 0
  if (/^[a-z]$/iu.test(key)) {
    keyCode = key.toUpperCase().charCodeAt(0)
    key = shiftKey ? key.toUpperCase() : key.toLowerCase()
  } else if (shiftKey) key = SHIFTED[key] ?? key
  return new KeyboardEvent('keydown', {
    key,
    keyCode,
    shiftKey,
    ctrlKey,
    altKey,
    bubbles: true,
    cancelable: true,
  })
}
