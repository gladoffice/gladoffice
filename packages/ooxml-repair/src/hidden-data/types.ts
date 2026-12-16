// SPDX-License-Identifier: Apache-2.0
// Hidden data in Word, Excel and PowerPoint packages (docs/spec/office-hidden-data.md).
import type { Kind } from '../package'

export type { Kind }

/** The categories, in the order the dialog and the CLI list them. */
export const HIDDEN_DATA_CATEGORIES = [
  'properties',
  'personal-info',
  'comments',
  'revisions',
  'hidden-text',
  'hidden-sheets',
  'hidden-rows-columns',
  'hidden-slides',
  'notes',
  'custom-xml',
  'picture-metadata',
  'external-links',
  'macros',
] as const

export type HiddenCategory = (typeof HIDDEN_DATA_CATEGORIES)[number]

/** Ticked by default: they change nothing the reader of the document sees. */
export const HIDDEN_DATA_DEFAULTS: readonly HiddenCategory[] = [
  'properties',
  'personal-info',
  'picture-metadata',
]

/** Categories whose removal deletes content the author made (the dialog warns). */
export const HIDDEN_DATA_DELETES_CONTENT: readonly HiddenCategory[] = [
  'hidden-text',
  'hidden-sheets',
  'hidden-rows-columns',
  'hidden-slides',
  'notes',
  'macros',
]

/** a field an item names, by the English words the CLI prints for it */
const FIELDS = {
  author: 'author',
  'last-modified-by': 'last modified by',
  title: 'title',
  subject: 'subject',
  keywords: 'keywords',
  description: 'description',
  category: 'category',
  status: 'status',
  'last-printed': 'last printed',
  company: 'company',
  manager: 'manager',
  'hyperlink-base': 'hyperlink base',
  variable: 'variable',
  template: 'template',
  person: 'person',
} as const

export type HiddenItemField = keyof typeof FIELDS

/**
 * One thing found, its words from the file (`text`) apart from the ones an interface says in
 * its own language: the field it is the value of, or the slide it is on (`pictures`: a notes
 * page that holds only pictures, no text).
 */
export interface HiddenItem {
  text: string
  field?: HiddenItemField
  slide?: number
  pictures?: true
}

/** An item as the CLI and MCP print it: `author: Jane Doe`, `slide 3: (picture)`. */
export function itemText(item: HiddenItem): string {
  const text = item.pictures ? '(picture)' : item.text
  if (item.slide !== undefined) return `slide ${item.slide}: ${text}`
  return item.field ? `${FIELDS[item.field]}: ${text}` : text
}

export interface HiddenFinding {
  category: HiddenCategory
  /** how many: properties, comments, changes, runs, sheets, cells, slides, parts, pictures… */
  count: number
  /** short items for the reader (a property, a sheet's name, a slide's notes); at most 20 */
  items: HiddenItem[]
}

export const isHiddenCategory = (id: string): id is HiddenCategory =>
  (HIDDEN_DATA_CATEGORIES as readonly string[]).includes(id)
