// SPDX-License-Identifier: Apache-2.0
// The site's strings in each language (docs/spec/styles-site.md, Languages).
/// <reference types="astro/client" />
import type { Strings } from '../i18n/types'
import type { OccasionStrings } from './occasion.svelte'
import type { SiteLang } from './types'

const dictionaries = import.meta.glob<{ default: Strings }>('../i18n/*.ts', { eager: true })

/** The dictionary of `lang`; English for a language not yet translated. */
export function stringsFor(lang: SiteLang): Strings {
  return (dictionaries[`../i18n/${lang}.ts`] ?? dictionaries['../i18n/en.ts'])!.default
}

/** `{name}` placeholders filled in */
export const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (all, key: string) => (key in values ? String(values[key]) : all))

/** A count with the language's plural form: `<key>_one` or `<key>_other`. */
export function plural(
  s: Strings,
  lang: SiteLang,
  key: 'templates' | 'searchResults',
  count: number,
): string {
  const form = new Intl.PluralRules(lang).select(count) === 'one' ? 'one' : 'other'
  return fill(s[`${key}_${form}`], { count: count.toLocaleString(lang) })
}

/** the occasion menu's and the calendar block's strings (Today's style, The occasion menu) */
export const occasionStrings = (s: Strings): OccasionStrings => ({
  menu: s.occasionMenu,
  usingToday: s.occasionUsingToday,
  using: s.occasionUsing,
  short: s.occasionShort,
  useNone: s.occasionUseNone,
  backToToday: s.occasionBackToToday,
  calendar: s.occasionCalendar,
  preview: s.occasionPreview,
  use: s.occasionUse,
  template: s.occasionTemplate,
  style: s.occasionStyle,
  inUse: s.occasionInUse,
  noneInUse: s.occasionNoneInUse,
  newTab: s.newTab,
})
