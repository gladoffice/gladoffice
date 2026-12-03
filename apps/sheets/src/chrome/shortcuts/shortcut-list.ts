// SPDX-License-Identifier: Apache-2.0
// The Keyboard shortcuts list as the Spreadsheet app shows it, for Help's keyboard page
// (docs/spec/editors.md, Keyboard shortcuts button; docs/spec/help-site.md, Guide pages): the
// same rows and names as ShortcutsList.svelte, the dictionaries loaded with plain imports.
import { IS_MAC, format, platformShortcuts, type Lang } from '@gladoffice/i18n'
import type { ShortcutGroup } from '@gladoffice/ui/shortcut-types'
import { en as aiEn } from '../../renderer/i18n/ai/en'
import { en as appEn } from '../../renderer/i18n/app/en'
import { en as dialogsEn } from '../../renderer/i18n/dialogs/en'
import { GROUPS, sheetsShortcutRows, type ShortcutLabel } from './rows'
import { en } from './locales/en'

type Table = Record<string, string>
/** the Sheets dictionaries' English, as renderer/i18n/strings.ts merges them */
const englishStrings: Table = { ...appEn, ...dialogsEn, ...aiEn }

/** a Sheets dictionary shard of a language; each exports one table named after it */
async function shard(part: 'app' | 'dialogs' | 'ai', lang: Lang): Promise<Table> {
  const module = (await import(`../../renderer/i18n/${part}/${lang}.ts`)) as Record<string, Table>
  return module[lang === 'zh-TW' ? 'zhTW' : lang] ?? {}
}

/** `inApp`: the list a GladOffice app shows (its sheet keys differ from a browser tab's) */
export async function shortcutList(lang: Lang, inApp = false): Promise<ShortcutGroup[]> {
  const own: Table =
    lang === 'en' ? en : ((await import(`./locales/${lang}.ts`)) as { default: Table }).default
  const sheets: Table =
    lang === 'en'
      ? englishStrings
      : {
          ...(await shard('app', lang)),
          ...(await shard('dialogs', lang)),
          ...(await shard('ai', lang)),
        }
  // as the list's own dictionary and the Sheets translator give them
  const name = (label: string) =>
    label in en
      ? format(platformShortcuts(own[label] ?? en[label as ShortcutLabel], lang), undefined, lang)
      : format(platformShortcuts(sheets[label] ?? englishStrings[label] ?? label, lang))
  const rows = sheetsShortcutRows(inApp, IS_MAC)
  return GROUPS.map((group) => ({
    title: name(group),
    rows: rows
      .filter((row) => row.group === group)
      .map((row) => ({
        id: row.id,
        label: name(row.label),
        keys: row.keys.map((keys) => platformShortcuts(keys, lang)),
      })),
  }))
}
