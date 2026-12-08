// SPDX-License-Identifier: Apache-2.0
// A Keyboard shortcuts list kept as one flat key table (docs/spec/editors.md, Keyboard
// shortcuts button; Code & Text and Audio): the rows the dialog shows and the rows command
// search lists as shortcut-only commands, from the same table. Loaded with the list or the
// search, never in an editor's first open.
import { IS_MAC, platformShortcuts, type Lang } from '@gladoffice/i18n'
import type { SearchCommand } from './command-search/types'
import type { ShortcutGroup } from './shortcut-types'

export interface KeyTableRow<L extends string = string> {
  id: string
  /** a key of the editor's own dictionary */
  label: L
  /** in Mac notation: ⌘ is Ctrl on Windows and Linux (`platformShortcuts`) */
  keys: readonly string[]
  /** where a Mac binds other keys (CodeMirror's `mac` bindings) */
  mac?: readonly string[]
}

/** the row's keys on this system, in its own names */
export const tableKeys = (row: KeyTableRow, lang: Lang, mac = IS_MAC): string[] =>
  (mac && row.mac ? row.mac : row.keys).map((keys) => platformShortcuts(keys, lang, mac))

/** the dialog's groups: one untitled list in its two columns, as Music's */
export function tableGroups<L extends string>(
  rows: readonly KeyTableRow<L>[],
  name: (label: L) => string,
  lang: Lang,
  mac = IS_MAC,
): ShortcutGroup[] {
  const shown = rows.map((row) => ({
    id: row.id,
    label: name(row.label),
    keys: tableKeys(row, lang, mac),
  }))
  const half = Math.ceil(shown.length / 2)
  return [{ rows: shown.slice(0, half) }, { rows: shown.slice(half) }]
}

/**
 * The rows no control shows, as command search's shortcut-only commands `shortcut.<id>`
 * (docs/spec/command-search.md, Commands with no visible place).
 */
export function tableCommands<L extends string>(
  rows: readonly KeyTableRow<L>[],
  shown: ReadonlySet<string>,
  name: (label: L) => string,
  english: Record<L, string>,
  lang: Lang,
): SearchCommand[] {
  return rows
    .filter((row) => !shown.has(row.id))
    .map((row) => ({
      id: `shortcut.${row.id}`,
      name: name(row.label),
      ...(lang === 'en' ? {} : { nameEn: english[row.label] }),
      path: [],
      shortcut: tableKeys(row, lang).join(', '),
      place: 'shortcut' as const,
    }))
}
