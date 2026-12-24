// SPDX-License-Identifier: Apache-2.0
// The Keyboard shortcuts list's sections and shown keys (docs/spec/image-editor.md, Keyboard):
// read by the list (ShortcutsDialog.svelte), the command search and Help's keyboard page
// (shortcut-list.ts), all loaded on use, never by the editor's first open (Budgets); in the web
// build they travel with the long actions' chunk (apps/web/config/shared-helpers.ts,
// imageOnUse). The key table is keys.ts.
import type { Lang } from '@gladoffice/i18n'
import type { Key } from './i18n'
import { formatCombo, type KeyRow, type Section } from './keys'
import './late/words'

/** the sections of the shortcuts list, in order, with their headings */
export const SECTIONS: readonly { id: Section; name: Key }[] = [
  { id: 'tools', name: 'shortcutTools' },
  { id: 'colors', name: 'shortcutColors' },
  { id: 'selection', name: 'shortcutSelection' },
  { id: 'layers', name: 'layers' },
  { id: 'image', name: 'imageMenu' },
  { id: 'view', name: 'shortcutView' },
  { id: 'history', name: 'history' },
  { id: 'file', name: 'shortcutFile' },
]

/** what the shortcuts list shows for a row */
export function shownKeys(row: KeyRow, mac: boolean, lang?: Lang): string[] {
  return (row.show ?? row.keys).map((combo) => formatCombo(combo, mac, lang))
}
