// SPDX-License-Identifier: Apache-2.0
// The site's strings in each language (docs/spec/styles-site.md, Languages).
/// <reference types="astro/client" />
import type { PendingKey, Strings } from '../i18n/types'
import type { DayStrings } from './day-card'
import type { OccasionStrings } from './occasion.svelte'
import type { SiteFormatId } from './formats'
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
  templateIn: s.occasionTemplateIn,
  preview: s.occasionPreviewShort,
  use: s.useShort,
  previewNamed: s.occasionPreviewNamed,
  useNamed: s.occasionUseNamed,
  style: s.occasionStyle,
  inUse: s.occasionInUse,
  noneInUse: s.occasionNoneInUse,
  openCalendar: s.occasionOpenCalendar,
  showMonth: s.occasionShowMonth,
  newTab: s.newTab,
})

/** the solar terms' keys, Minor Cold first (The calendar, the day card) */
const TERMS = [
  'termXiaohan',
  'termDahan',
  'termLichun',
  'termYushui',
  'termJingzhe',
  'termChunfen',
  'termQingming',
  'termGuyu',
  'termLixia',
  'termXiaoman',
  'termMangzhong',
  'termXiazhi',
  'termXiaoshu',
  'termDashu',
  'termLiqiu',
  'termChushu',
  'termBailu',
  'termQiufen',
  'termHanlu',
  'termShuangjiang',
  'termLidong',
  'termXiaoxue',
  'termDaxue',
  'termDongzhi',
] as const satisfies readonly (keyof Strings)[]

/** the day card's row strings (The calendar) */
export const dayStrings = (s: Strings): DayStrings => ({
  chinese: s.dayChinese,
  lunar: s.dayLunar,
  lunarLeap: s.dayLunarLeap,
  solarTerm: s.daySolarTerm,
  islamic: s.dayIslamic,
  hebrew: s.dayHebrew,
  persian: s.dayPersian,
  indian: s.dayIndian,
  japanese: s.dayJapanese,
  terms: TERMS.map((key) => s[key]),
})

const FORMAT_KEYS: Record<SiteFormatId, string> = {
  presentation: 'Presentation',
  website: 'Website',
  'mobile-app': 'MobileApp',
  flyer: 'Flyer',
  resume: 'Resume',
  invitation: 'Invitation',
  infographic: 'Infographic',
  poster: 'Poster',
  'business-card': 'BusinessCard',
  certificate: 'Certificate',
  'social-post': 'SocialPost',
  'social-story': 'SocialStory',
}

/** a blank format's button label and its full name, `{style}` to fill (Style page) */
export function formatStrings(s: Strings, id: SiteFormatId): { label: string; named: string } {
  const key = FORMAT_KEYS[id]
  return {
    label: s[`format${key}` as Exclude<keyof Strings, PendingKey>],
    named: s[`start${key}` as Exclude<keyof Strings, PendingKey>],
  }
}
