// SPDX-License-Identifier: Apache-2.0
import type { ArtboardDocument, MasterPage, Page } from '../types'

/**
 * Slide Master view: the document's pages are the master and its layouts while it is
 * open; this keeps the slides, the history and the masters as they were.
 */
export interface MasterView {
  slides: Page[]
  pageIndex: number
  past: ArtboardDocument[]
  future: ArtboardDocument[]
  before: ArtboardDocument
  /** the master pages as the view opened (made then for a deck that had none) */
  masters: MasterPage[]
}
