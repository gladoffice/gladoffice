// SPDX-License-Identifier: Apache-2.0
// The Keyboard shortcuts list as the Image app shows it, for Help's keyboard page
// (docs/spec/editors.md, Keyboard shortcuts button; docs/spec/help-site.md, Guide pages): the
// key table of every built-in tool and pack (editor/state.svelte.ts keyRows), grouped and
// named as ShortcutsDialog.svelte does, the dictionaries loaded with plain imports.
import { IS_MAC, format, platformShortcuts, type Lang } from '@gladoffice/i18n'
import { COMMAND_SEARCH_KEYS } from '@gladoffice/ui/command-search/button'
import { REGION_KEYS, STATUS_BAR_KEYS } from '@gladoffice/ui/region-keys'
import type { ShortcutGroup } from '@gladoffice/ui/shortcut-types'
import { SECTIONS, shownKeys } from './key-sections'
import { keyTable, type KeyRow } from './keys'
import { en as lateEn } from './late/locales/en'
import './late/words'
import { en } from './locales/en'
import { PACKS } from './packs'
import { BUILTIN, railGroups } from './tools/registry'

type Table = Record<string, string>

const tableOf = async (load: () => Promise<{ default: Table }>, english: Table, lang: Lang) =>
  lang === 'en' ? english : { ...english, ...(await load()).default }

export async function shortcutList(lang: Lang): Promise<ShortcutGroup[]> {
  const strings = await tableOf(() => import(`./locales/${lang}.ts`), en, lang)
  const late = await tableOf(() => import(`./late/locales/${lang}.ts`), lateEn, lang)
  // the lazy dictionaries' text: the shortcuts in the system's form, placeholders filled
  const say = (table: Table, key: string) =>
    format(platformShortcuts(table[key] ?? key, lang), undefined, lang)
  const t = (key: string) => say(strings, key)
  const rail = railGroups([...BUILTIN, ...PACKS.flatMap((pack) => pack.tools)])
  const rows = keyTable(
    rail,
    PACKS.flatMap((pack) => pack.commands),
    PACKS.flatMap((pack) => pack.modes ?? []),
  )
  const label = (row: KeyRow) =>
    typeof row.label === 'string' ? t(row.label) : row.label.map(t).join(', ')
  return SECTIONS.map((section) => ({
    title: t(section.name),
    rows: rows
      .filter((row) => row.section === section.id)
      .flatMap((row) => [
        {
          id: row.id,
          label: label(row),
          keys: row.showText ? [t(row.showText)] : shownKeys(row, IS_MAC, lang),
        },
        // quick access's search and the shell's F6, after the list's own row (ShortcutsDialog.svelte)
        ...(row.id === 'shortcuts'
          ? [
              {
                id: 'searchCommands',
                label: say(late, 'searchCommands'),
                keys: [platformShortcuts(COMMAND_SEARCH_KEYS, lang, IS_MAC)],
              },
              {
                id: 'regions',
                label: say(late, 'regions'),
                keys: REGION_KEYS.map((keys) => platformShortcuts(keys, lang, IS_MAC)),
              },
              {
                id: 'statusBar',
                label: say(late, 'statusBar'),
                keys: STATUS_BAR_KEYS.map((keys) => platformShortcuts(keys, lang, IS_MAC)),
              },
            ]
          : []),
      ]),
  })).filter((section) => section.rows.length)
}
