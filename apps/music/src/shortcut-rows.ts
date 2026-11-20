// SPDX-License-Identifier: Apache-2.0
import type { ShortcutRow } from '@gladoffice/ui/svelte/ShortcutsDialog.svelte'

/**
 * The Keyboard shortcuts list's rows (docs/spec/music/editor.md, Keyboard): the one
 * translated summary, "A–G: write a note; 1–7: note length; …", split at its separators
 * (semicolons in Latin, CJK and Arabic, Japanese 、 and Korean commas before the next
 * "keys:") and each part at its first colon into keys and name. Loaded with the list only.
 */
export function shortcutRows(summary: string): ShortcutRow[] {
  return summary
    .split(/\s*(?:[;；؛、]|,(?=[^,]*[:：]))\s*/u)
    .map((part) => part.replace(/[.。．]\s*$/u, '').trim())
    .filter(Boolean)
    .map((part) => {
      const at = /\s*[:：]\s*/u.exec(part)
      return at
        ? { label: part.slice(at.index + at[0].length), keys: [part.slice(0, at.index)] }
        : { label: part, keys: [] }
    })
}
