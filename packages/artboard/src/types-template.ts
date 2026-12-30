// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// Modified by GladOffice.
// What the template catalogue says of a template (docs/spec/template-semantics.md).

/** Localized template metadata (searchable in every locale) */
interface TemplateI18nEntry {
  name?: string
  tags?: string[]
  description?: string
}

/** Template = document content + catalog metadata */
export interface TemplateMeta {
  id: string
  name: string
  category: string
  tags: string[]
  width: number
  height: number
  /** dominant colors for the gallery filter */
  palette: string[]
  /** premium-feeling short description shown in gallery */
  description?: string
  /** the model and effort that authored this template (e.g. 'Claude Opus 5.5 xhigh', 'GPT 6 Astra xhigh'; docs/spec/author-names.md) */
  author?: string
  /** translations keyed by locale (e.g. 'zh', 'fr') */
  i18n?: Record<string, TemplateI18nEntry>
  /** language of the design's own text (ISO 639-1, e.g. 'en', 'ar'); derived by the catalog build */
  lang?: string
  /** number of pages */
  pageCount?: number
  /** some pages are long, scrolling web pages (derived by the catalog build) */
  scroll?: boolean
  /** empty photo frames the user is expected to fill */
  photos?: number
  /** image elements that already carry artwork (derived by the catalog build) */
  images?: number
  /** languages the template's text has a translation in (derived by the catalog build) */
  tr?: string[]
  /** ids of the picker's styles its artwork is in (template-semantics.md, Styles and looks) */
  styles?: string[]
  /** ids of the templates' own looks: layout, composition and visual traits */
  looks?: string[]
  /** ids of the ways an animated template moves (template-semantics.md, Motions) */
  motions?: string[]
  /** ids of the days of the year it is made for (template-semantics.md, Occasions) */
  occasions?: string[]
  /** 0-100, 50 when absent: orders the library, never shown (template-semantics.md, Importance) */
  importance?: number
  /** ids of the use cases it is made for, most fitting first (template-semantics.md, Uses) */
  uses?: string[]
  /** another editor's gallery entry (svg-editor.md, Samples): its card shows this picture */
  thumb?: string
  /** that entry's file: the preview shows it, Use opens it */
  artwork?: string
}

/**
 * The use vocabulary's names in one language (`search/uses.<lang>.json`): group id → name,
 * use-case id → [name, group id]
 */
export interface UseNames {
  groups: Record<string, string>
  uses: Record<string, [string, string]>
}
