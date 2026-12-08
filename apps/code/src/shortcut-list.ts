// SPDX-License-Identifier: Apache-2.0
// The Keyboard shortcuts list as Code & Text shows it, for Help's keyboard page
// (docs/spec/editors.md, Keyboard shortcuts button; docs/spec/help-site.md, Guide pages): the
// rows of shortcut-rows.ts named as ShortcutsList.svelte names them, the dictionaries loaded
// with plain imports. One group: the dialog only splits it into two columns.
import type { Lang } from '@gladoffice/i18n'
import { tableGroups } from '@gladoffice/ui/shortcut-table'
import type { ShortcutGroup } from '@gladoffice/ui/shortcut-types'
import { CODE_SHORTCUT_ROWS, rowLabel } from './shortcut-rows'
import { en, type CodeStrings } from './strings'

export async function shortcutList(lang: Lang): Promise<ShortcutGroup[]> {
  const strings: CodeStrings =
    lang === 'en' ? en : { ...en, ...(await import(`./i18n/${lang}.ts`)).default }
  const groups = tableGroups(CODE_SHORTCUT_ROWS, (key) => rowLabel(strings, key), lang)
  return [{ rows: groups.flatMap((group) => group.rows) }]
}
