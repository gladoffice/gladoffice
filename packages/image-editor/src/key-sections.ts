// SPDX-License-Identifier: Apache-2.0
// The Keyboard shortcuts list's sections (docs/spec/image-editor.md, Keyboard): read by the
// list (ShortcutsDialog.svelte, loaded on use) and Help's keyboard page (shortcut-list.ts),
// never by the editor's first open (Budgets); the key table is keys.ts.
import type { Key } from './i18n'
import type { Section } from './keys'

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
