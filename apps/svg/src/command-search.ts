// SPDX-License-Identifier: Apache-2.0
// SVG Vector's command search (docs/spec/command-search.md, The index and the adapters): the
// shared generic adapter over the editor's root, its Edit and View menus and its dictionary,
// with the Keyboard shortcuts list's key-only rows. Loaded when the search first opens.
import { normalizeLang, platformShortcuts } from '@gladoffice/i18n'
import { domSource, type CommandSearchSource } from '@gladoffice/ui/command-search'
import { menusIn } from './components/MenuBar/menus'
import { GROUPS } from './components/ShortcutsModal/ShortcutsModal.svelte'
import { getLocaleMap } from './i18n'
import { en } from './i18n/en'
import type { Editor } from './store/editor.svelte'

/** The adapter for `editor`, whose File row is `header`. */
export function source(editor: Editor, header: HTMLElement): CommandSearchSource {
  const root = () => header.closest('.gladoffice-svg')
  return domSource({
    editor: 'svg',
    root,
    menus: () => [{ bar: '.menu-bar .gladoffice-menubar', menus: menusIn(editor) }],
    dictionaries: () => [[getLocaleMap(editor.locale) ?? en, en]],
    // Edit › Delete removes the selection without asking
    noRun: ['svg.edit.delete'],
    // the shortcuts list's rows that no menu row or drawn control shows (same key or name)
    more: () => {
      const shown = new Set<string>()
      for (const menu of menusIn(editor))
        for (const row of menu.entries?.() ?? [])
          if (row !== 'separator')
            shown.add(row.label).add(('shortcut' in row && row.shortcut) || '')
      for (const control of root()?.querySelectorAll('[data-command]') ?? [])
        shown.add(/\(([^()]+)\)$/.exec(control.getAttribute('title') ?? '')?.[1] ?? '')
      for (const key of root()?.querySelectorAll('.gladoffice-file-menu-key') ?? [])
        shown.add(key.textContent?.trim() ?? '')
      const t = editor.t
      return GROUPS.flatMap((group) =>
        group.rows
          .filter(
            ([key, label]) =>
              !shown.has(platformShortcuts(t(key), normalizeLang(editor.locale))) &&
              !shown.has(t(label)),
          )
          .map(([key, label]) => ({
            id: `svg.key.${key.slice(key.lastIndexOf('.') + 1)}`,
            name: t(label),
            path: [],
            shortcut: platformShortcuts(t(key), normalizeLang(editor.locale)),
            place: 'shortcut' as const,
          })),
      )
    },
  })
}
