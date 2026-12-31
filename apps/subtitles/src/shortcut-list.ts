// SPDX-License-Identifier: Apache-2.0
// The Keyboard shortcuts list as the Subtitle editor shows it, for Help's keyboard page
// (docs/spec/editors.md, Keyboard shortcuts button; docs/spec/help-site.md, Guide pages): the
// rows of shortcut-rows.ts named as ShortcutsList.svelte names them, the dictionaries loaded
// with plain imports. One group: the dialog only splits it into two columns.
import type { Lang } from '@gladoffice/i18n'
import { tableGroups } from '@gladoffice/ui/shortcut-table'
import type { ShortcutGroup } from '@gladoffice/ui/shortcut-types'
import { en, text, type Strings } from './i18n'
import { SUBTITLE_SHORTCUT_ROWS } from './shortcut-rows'

export async function shortcutList(lang: Lang): Promise<ShortcutGroup[]> {
  const strings: Strings =
    lang === 'en' ? en : { ...en, ...(await import(`./locales/${lang}.ts`)).default }
  const groups = tableGroups(SUBTITLE_SHORTCUT_ROWS, (key) => text(strings, lang, key), lang)
  return [{ rows: groups.flatMap((group) => group.rows) }]
}
