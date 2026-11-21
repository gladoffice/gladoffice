// SPDX-License-Identifier: Apache-2.0
// Command search's lazy dictionary (docs/spec/command-search.md, Strings): English with the
// search's code, every other language fetched when the search first opens.
import { lazyStrings } from '@gladoffice/i18n/lazy-strings'
import { en } from './locales/en'

export type SearchStrings = Record<keyof typeof en, string>

export const searchStrings = lazyStrings<SearchStrings>(
  en,
  import.meta.glob<{ default: SearchStrings }>(['./locales/*.ts', '!./locales/en.ts']),
)
