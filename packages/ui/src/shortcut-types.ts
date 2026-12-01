// SPDX-License-Identifier: Apache-2.0
// The Keyboard shortcuts list's rows and groups (docs/spec/editors.md, Keyboard shortcuts
// button), in a plain module so code checked without Svelte (the editors' `shortcut-list`
// modules) can name them; svelte/ShortcutsDialog.svelte exports the same types.

/** a row: its name and the keys that do it, each shown in its own key cap */
export interface ShortcutRow {
  /** the row's `data-shortcut-row`, for an editor's tests */
  id?: string
  label: string
  keys: readonly string[]
  /** an AI command: Help's keyboard page marks it (docs/spec/help-site.md, Guide pages) */
  ai?: boolean
}
/** a group of rows under a small heading; a list of one group may leave the heading out */
export interface ShortcutGroup {
  title?: string
  rows: readonly ShortcutRow[]
}
