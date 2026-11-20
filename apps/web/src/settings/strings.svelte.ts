// SPDX-License-Identifier: Apache-2.0
/**
 * The Settings dialog's strings (docs/spec/shell.md, Settings): a dictionary of its own,
 * loaded with the dialog, so the shell's first paint does not carry them. English ships with
 * them; every other language is fetched when first needed, and the dialog follows when it
 * arrives.
 */
import { reactiveStrings } from '@gladoffice/ui/svelte/reactive-strings'
import { currentLang } from '../i18n/runtime.svelte'
import { en } from './locales/en'

type SettingsKey = keyof typeof en
type Strings = Record<SettingsKey, string>

const { text } = reactiveStrings<Strings>(
  en,
  import.meta.glob<{ default: Strings }>(['./locales/*.ts', '!./locales/en.ts']),
)

/** a string in the interface language: English until its dictionary has arrived */
export function settingsText(key: SettingsKey, params?: Record<string, string | number>): string {
  return text(currentLang(), key, params)
}
