// SPDX-License-Identifier: Apache-2.0
/**
 * The Settings dialog's strings (docs/spec/shell.md, Settings): a dictionary of its own,
 * loaded with the dialog, so the shell's first paint does not carry them. English ships with
 * them; every other language is fetched when first needed, and the dialog follows when it
 * arrives.
 */
import { lazyStrings } from '@gladoffice/i18n/lazy-strings'
import { currentLang } from '../i18n/runtime.svelte'
import { en } from './locales/en'

type SettingsKey = keyof typeof en
type Strings = Record<SettingsKey, string>

const { stringsFor, text } = lazyStrings<Strings>(
  en,
  import.meta.glob<{ default: Strings }>(['./locales/*.ts', '!./locales/en.ts']),
)

/** the languages fetched so far (reactive: a label read before its language arrived follows it) */
const loaded = $state<Record<string, Strings>>({ en })

/** a string in the interface language: English until its dictionary has arrived */
export function settingsText(key: SettingsKey, params?: Record<string, string | number>): string {
  const lang = currentLang()
  const strings = loaded[lang]
  if (!strings) void stringsFor(lang).then((s) => (loaded[lang] = s))
  return text(strings ?? en, lang, key, params)
}
