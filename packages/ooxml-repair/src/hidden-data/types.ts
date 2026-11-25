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

export interface HiddenFinding {
  category: HiddenCategory
  /** how many: properties, comments, changes, runs, sheets, cells, slides, parts, pictures… */
  count: number
  /**
   * short, untranslated items for the reader: `author: Jane Doe`, a sheet's name,
   * `slide 3`, `photo.jpg: GPS`; at most 20
   */
  items: string[]
}

export const isHiddenCategory = (id: string): id is HiddenCategory =>
  (HIDDEN_DATA_CATEGORIES as readonly string[]).includes(id)
