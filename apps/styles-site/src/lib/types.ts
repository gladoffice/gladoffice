// SPDX-License-Identifier: Apache-2.0
// The shape of the style site's data (src/lib/build-data.ts writes it, the pages read it).
import type { Variant } from './variant'

/** Every interface language, in the shared language-menu order. */
export const SITE_LANGS = [
  'en',
  'fr',
  'zh',
  'zh-TW',
  'de',
  'es',
  'ja',
  'ko',
  'pt',
  'it',
  'ru',
  'ar',
  'hi',
  'id',
  'vi',
  'th',
  'nl',
  'pl',
  'cs',
  'ms',
  'he',
] as const
export type SiteLang = (typeof SITE_LANGS)[number]
/**
 * The languages a style's prompt is written in (stylepick's prompt strings), in the site's
 * order: the prompt's language picker (Style page, Prompt). Others get English with a note.
 */
export const PROMPT_LANGS = ['en', 'fr', 'zh', 'es', 'ja', 'ko'] as const
type PromptLang = (typeof PROMPT_LANGS)[number]
export const isPromptLang = (lang: string): lang is PromptLang =>
  (PROMPT_LANGS as readonly string[]).includes(lang)

/** the app's style picker strings the site reuses (packages/artboard/src/i18n) */
export const PICKER_KEYS = [
  'Any',
  'Era',
  'Region',
  'Use',
  'Complexity',
  'Up to {n}',
  'Mood',
  'Clear filters',
  'No styles found',
  'Copy prompt',
  'More styles like this',
  'Search styles',
] as const
export type PickerLabels = Record<(typeof PICKER_KEYS)[number], string>

export interface Hero {
  /** `site`: a website template shown live; `render`: a larger render of another template */
  kind: 'site' | 'render'
  id: string
  /** a site's preview languages, its own first (`previewLangs`, lib/preview.mjs) */
  langs?: string[]
}

export interface Design {
  /** the eight role colours of each set, checked for contrast */
  light: Record<string, string>
  dark: Record<string, string>
  lead: 'light' | 'dark'
  display: { family: string; weight: number }
  body: { family: string; weight: number }
  /** corner radius, px on a 400 px card */
  radius: number
  outlined: boolean
  shadow: boolean
  /** the divider: width at a 1000 px page, dash, compound */
  line: { px: number; dash?: string; compound?: string }
}

export interface Style {
  id: string
  /** taxonomy top level */
  family: string
  /** `<family>/<subcategory>` */
  category: string
  subcategory: Record<SiteLang, string>
  names: Record<SiteLang, string>
  /** other names and search terms */
  terms: Record<SiteLang, string[]>
  description: Partial<Record<SiteLang, string>>
  eras: Record<SiteLang, string[]>
  uses: Record<SiteLang, string[]>
  /** the picker's facets, by id (Browsing the styles); temperament packed as in `Row` */
  facets: {
    era: string[]
    regions: string[]
    uses: string[]
    complexity: number
    temperament: string
  }
  /** ids of the styles the picker calls similar, best first */
  similar: string[]
  /** showcase pictures, `<id>--<theme>.webp` */
  pictures: { theme: 'still' | 'scene' | 'person'; name: string }[]
  /** ids of the templates that list the style */
  templates: string[]
  hero?: Hero
  design: Design
  variant: Variant
  loud: boolean
}

export interface TemplateCard {
  id: string
  category: string
  /** the catalogue's English base name */
  name: string
  /** its names in other languages, where the catalogue has them */
  names: Partial<Record<SiteLang, string>>
  width: number
  height: number
  /** its own language ('und' or none: language-neutral) */
  lang?: string
  /** its place in the catalogue's order, newest first (template-semantics.md, Creation time) */
  at: number
}

export interface SiteData {
  /** the browser's option names in each language */
  browse: Record<SiteLang, import('./browse').BrowseDefs>
  pickerLabels: Record<SiteLang, PickerLabels>
  families: { id: string; name: Record<SiteLang, string> }[]
  styles: Style[]
  templates: Record<string, TemplateCard>
  categoryLabels: Record<SiteLang, Record<string, string>>
  /** today's style: every occasion's theme from its primary website (Today's style) */
  today: {
    themes: import('./today-theme').TodayTheme[]
    occasions: {
      id: string
      template: string
      theme: number
      /** the template's first style (Today's style, The occasion menu) */
      style?: string
      /** a fixed date, `MM-DD` */
      date?: string
      names: Record<SiteLang, string>
    }[]
    /** `{ id: { year: ["MM-DD", …] } }` */
    movable: Record<string, Record<string, string[]>>
    /** the conversion tables for the calendar's day card */
    tables: NonNullable<import('./day-card').CalendarData['c']>
  }
  /** hosted families: slug, CSS stack, `@font-face` rules with `{FONTS}` for the font site */
  fonts: Record<string, { slug: string; stack: string; css: string }>
}
