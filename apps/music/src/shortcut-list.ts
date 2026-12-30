// SPDX-License-Identifier: Apache-2.0
// The Keyboard shortcuts list as Music & Scores shows it, for Help's keyboard page
// (docs/spec/editors.md, Keyboard shortcuts button; docs/spec/help-site.md, Guide pages): the
// translated summary split into rows (shortcut-rows.ts), then Search commands and the shell's
// F6, as ShortcutsList.svelte builds them, the dictionaries loaded with plain imports. One
// group: the dialog only splits it into two columns.
import { format, platformShortcuts, type Lang } from '@gladoffice/i18n'
import { COMMAND_SEARCH_KEYS } from '@gladoffice/ui/command-search/button'
import { REGION_KEYS, STATUS_BAR_KEYS } from '@gladoffice/ui/region-keys'
import type { ShortcutGroup } from '@gladoffice/ui/shortcut-types'
import { en as lateEn } from './late/locales/en'
import { shortcutRows } from './shortcut-rows'
import { en } from './strings'

type Table = Record<string, string>

const tableOf = async (load: () => Promise<{ default: Table }>, english: Table, lang: Lang) =>
  lang === 'en' ? english : { ...english, ...(await load()).default }

export async function shortcutList(lang: Lang): Promise<ShortcutGroup[]> {
  const strings = await tableOf(() => import(`./i18n/${lang}.ts`), en, lang)
  const late = await tableOf(() => import(`./late/locales/${lang}.ts`), lateEn, lang)
  return [
    {
      rows: [
        ...shortcutRows(platformShortcuts(format(strings.keyboardShortcuts!), lang)),
        {
          label: format(strings.searchCommands!),
          keys: [platformShortcuts(COMMAND_SEARCH_KEYS, lang)],
        },
        {
          id: 'regions',
          label: format(platformShortcuts(late.regions!, lang)),
          keys: REGION_KEYS.map((keys) => platformShortcuts(keys, lang)),
        },
        {
          id: 'statusBar',
          label: late.statusBar!,
          keys: STATUS_BAR_KEYS.map((keys) => platformShortcuts(keys, lang)),
        },
      ],
    },
  ]
}
