// SPDX-License-Identifier: Apache-2.0
import { isComposing } from '@gladoffice/ui/composing'

/**
 * A key as a shortcut reads it, in lower case (docs/spec/quality.md, Shortcut letters): the
 * letter the layout types (AZERTY's A is on the KeyQ place), or the letter of the key's place
 * where the layout has no Latin letters (Russian, Arabic) or macOS's Option types a sign.
 * Punctuation is never a letter: Dvorak, AZERTY and Colemak have it on letter places.
 */
export function letterKey(e: {
  key: string
  code?: string
  altKey?: boolean
  isComposing?: boolean
  keyCode?: number
}): string {
  // an input method that converts keeps the key, though `code` names its place
  if (e.key === 'Process' || isComposing(e)) return 'process'
  // Turkish: the dotless i's key is Ctrl+I's. Chrome's autofill sends a keydown without a key
  const key = e.key === '\u0131' ? 'i' : (e.key ?? '').toLowerCase()
  if (/^[a-z]$/.test(key)) return key
  const typed = !e.altKey && /^[,.;:'"?!<>\p{Script=Latin}]$/u.test(e.key)
  return (!typed && /^Key([A-Z])$/.exec(e.code ?? '')?.[1]?.toLowerCase()) || key
}

/**
 * A menu's letter keys: the next row whose name starts with the letters typed; one letter
 * pressed again goes on to the next such row. A letter that names no row as typed is tried by
 * its key's Latin place (English rows under a Russian layout). Null for any other key.
 */
export function letterSearch(name = (row: HTMLElement) => row.textContent) {
  let typed = ''
  let last = 0
  return <T extends HTMLElement>(event: KeyboardEvent, rows: T[], lang?: string): T | null => {
    if (!/^\S$/u.test(event.key) || event.ctrlKey || event.metaKey || event.altKey) return null
    const now = Date.now()
    typed = now - last < 700 ? typed + event.key : event.key
    last = now
    const letters = [...typed]
    const query = letters.every((letter) => letter === letters[0]) ? letters[0]! : typed
    const at = rows.findIndex((row) => row.contains(row.ownerDocument.activeElement)) + 1
    const order = [...rows.slice(at), ...rows.slice(0, at)]
    const starts = (text: string) =>
      order.find((row) => name(row).trim().toLocaleLowerCase(lang).startsWith(text))
    return (
      starts(query.toLocaleLowerCase(lang)) ??
      (query === event.key ? starts(letterKey(event)) : undefined) ??
      null
    )
  }
}
