// SPDX-License-Identifier: Apache-2.0
/**
 * The picture editor's own dictionaries, so every editor and the Picture tab show it in the UI
 * language (docs/spec/i18n.md): English ships with the editor, every other language is
 * fetched when first needed.
 */
import { lazyStrings, uiLang } from '@gladoffice/i18n/lazy-strings'
import { en } from './locales/en'

export type Key = keyof typeof en
export type Strings = Record<Key, string>

export const { stringsFor, text } = lazyStrings<Strings>(
  en,
  import.meta.glob<{ default: Strings }>(['./locales/*.ts', '!./locales/en.ts']),
)

export { en, uiLang }
