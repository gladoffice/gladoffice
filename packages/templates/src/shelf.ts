// SPDX-License-Identifier: MIT
/**
 * The Home strip's catalogue (docs/spec/shell.md, Home › Templates › Home strip), apart from the
 * library (`.`), which Slides and Design wait for when they open: they never show the strip, and
 * its file grows with every batch of templates.
 */
import type { TemplateMeta } from '@gladoffice/artboard/model'
import { TEMPLATE_INDEX } from '.'
import featured from './featured.json'
import shelfFile from './shelf.json'
import { decodeShelf, type Columns } from '../scripts/summary-core.mjs'

export {
  SHELF_CATEGORIES,
  SHELF_POOL,
  SHELF_VIDEO,
  withShelfVideo,
} from '../scripts/shelf-core.mjs'

/** The strip's pools for every interface language, with what a card reads; the file leaves out tags. */
export const SHELF_CANDIDATES: TemplateMeta[] = decodeShelf(
  shelfFile as Columns,
  TEMPLATE_INDEX,
).map((meta) => ({ ...(meta as Omit<TemplateMeta, 'tags'>), tags: [] }))

/** Hand-picked templates: they join the strip's rotation of their category */
export const FEATURED = featured as {
  presentation: string[]
  website: string[]
  'mobile-app': string[]
  more: string[]
}
