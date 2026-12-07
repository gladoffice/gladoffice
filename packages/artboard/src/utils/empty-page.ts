// SPDX-License-Identifier: Apache-2.0
// Empty pages and the empty deck (docs/spec/template-semantics.md, One template page;
// docs/spec/editors/presentation.md, Choose a template). Light: the canvas reads it on
// every change.
import type { ArtboardDocument, CanvasElement, Page } from '../types'
import { resolveKind } from '../export/html/kind'
import { isGenerated } from '../site/standard'

/** a slide's own element that holds nothing: an empty layout placeholder (or the master's) */
const emptyOnSlide = (el: CanvasElement): boolean =>
  !!el.master || (el.type === 'text' && !!el.placeholder && !el.text.trim())

/**
 * A page "Add this page" replaces instead of adding after it: a slide with only empty
 * placeholders, any other page with no elements; never one with speaker notes, comments, a
 * background picture, a print texture (grain) or a background the user set (all of which a replacement would lose),
 * nor a generated standard page, nor a website article (its post: date, tags, and a draft
 * mark that keeps it out of the export).
 */
export function isEmptyPage(doc: ArtboardDocument, page: Page): boolean {
  if (page.notes?.trim() || page.comments?.length || page.post || isGenerated(page)) return false
  if (page.backgroundImage || page.grain || page.custom?.includes('background')) return false
  return resolveKind(doc) === 'deck'
    ? page.elements.every(emptyOnSlide)
    : page.elements.length === 0
}

/** An empty deck: one slide with only empty placeholders, nothing else. */
export function isEmptyDeck(doc: ArtboardDocument): boolean {
  return resolveKind(doc) === 'deck' && doc.pages.length === 1 && isEmptyPage(doc, doc.pages[0]!)
}
