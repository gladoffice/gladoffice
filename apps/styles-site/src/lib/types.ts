// SPDX-License-Identifier: Apache-2.0
// The shape of the style site's data (src/lib/build-data.ts writes it, the pages read it).
import type { Variant } from './variant'

/** The site's languages, in menu order (the languages of the style descriptions). */
export const SITE_LANGS = ['en', 'fr', 'zh', 'zh-TW', 'de', 'es', 'ja', 'ko', 'pt', 'it'] as const
export type SiteLang = (typeof SITE_LANGS)[number]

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
  /** the template's own name */
  name: string
  /** its names in other languages, where the catalogue has them */
  names: Partial<Record<SiteLang, string>>
  width: number
  height: number
}

export interface SiteData {
  families: { id: string; name: Record<SiteLang, string> }[]
  styles: Style[]
  templates: Record<string, TemplateCard>
  categoryLabels: Record<SiteLang, Record<string, string>>
  /** hosted families: slug, CSS stack, `@font-face` rules with `{FONTS}` for the font site */
  fonts: Record<string, { slug: string; stack: string; css: string }>
}
