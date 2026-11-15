// SPDX-License-Identifier: MIT
/** Types of translations.mjs, for its JSDoc (tsconfig.tools.json). */
import type { textElements } from '../scripts/translations-core.mjs'

export type { TemplateTranslation } from '../scripts/translations-core.mjs'

/** an item of a translation job: its key and source text, and whatever the job adds */
export interface JobItem {
  key: string
  text: string
  stale?: string
  previous?: string
  [field: string]: unknown
}

/** a text element of a template with its key and page */
export type TextEl = ReturnType<typeof textElements>[number]

/** a canvas's 2D context (getContext('2d') on a canvas the code just made never returns null) */
export type Canvas2D = CanvasRenderingContext2D
