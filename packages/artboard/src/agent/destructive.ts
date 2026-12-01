// SPDX-License-Identifier: Apache-2.0
/**
 * Artboard calls the dock confirms first (docs/spec/ai.md, Confirming destructive
 * actions): removing pages or slides, removing many elements, and replacing every page
 * of a document that holds content. Only what was there when the run began counts: the
 * run's own output (a template it applied, pages it wrote) is not the user's to lose, and
 * a call that names nothing that exists is refused by the tool, never asked about.
 * Read-only.
 */
import type { DestructiveNotice } from '@gladoffice/platform'
import { normalizeOps, opAliasIndex } from '@gladoffice/platform/op-catalog'
import { sectionRanges } from '../sections/sections'
import type { ArtboardDocument, CanvasElement } from '../types'
import { holdsContent } from '../utils/take-template'
import { resolveKind } from '../export/html/kind'
import { designOpCatalogBody } from './design-ops'

/**
 * A call's input as the surface reads it, for the confirm and the run alike: a design_apply
 * batch with each op in its canonical form (docs/spec/agent-editors.md, Op aliases), so an
 * alias (deleteSlide) is asked about and applied as what it stands for (removePage).
 */
export function canonicalDesignInput(
  name: string,
  input: Record<string, unknown>,
): Record<string, unknown> {
  if (name !== 'design_apply' || !Array.isArray(input.ops)) return input
  const ops = normalizeOps(opAliasIndex(designOpCatalogBody().ops), input.ops)
  return ops === input.ops ? input : { ...input, ops }
}

/** Removing this many elements in one batch is confirmed. */
const LARGE_ELEMENT_COUNT = 10

type Op = Record<string, unknown>
const hasContent = (doc: ArtboardDocument) => doc.pages.some((page) => holdsContent(page.elements))

/** The pages a design_apply batch removes (removePage, removeSection with its slides). */
function removedPages(doc: ArtboardDocument, ops: Op[]): Set<number> {
  const removed = new Set<number>()
  const at = (ref: unknown) =>
    typeof ref === 'number' ? ref : doc.pages.findIndex((page) => page.id === ref)
  for (const op of ops) {
    if (op.op === 'removePage' || op.op === 'bulkCreate') {
      const index = at(op.page)
      if (index >= 0 && index < doc.pages.length) removed.add(index)
    } else if (op.op === 'removeSection' && op.withSlides === true) {
      for (const page of sectionRanges(doc).find((range) => range.section.id === op.id)?.pages ??
        [])
        removed.add(page)
    }
  }
  return removed
}

/** the ids of the elements with content (text with words, a picture), at any depth */
function contentIds(doc: ArtboardDocument): Set<string> {
  const ids = new Set<string>()
  const walk = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.master) continue
      if ((el.type === 'text' && el.text.trim()) || (el.type === 'image' && el.src)) ids.add(el.id)
      if (el.type === 'group') walk(el.children)
    }
  }
  for (const page of doc.pages) walk(page.elements)
  return ids
}
/** every element id of the document */
function allIds(doc: ArtboardDocument): Set<string> {
  const ids = new Set<string>()
  const walk = (els: CanvasElement[]) => {
    for (const el of els) {
      ids.add(el.id)
      if (el.type === 'group') walk(el.children)
    }
  }
  for (const page of doc.pages) walk(page.elements)
  return ids
}

/**
 * `doc` is the document now, `start` as the run found it (the same when the run has not
 * changed it yet); `templateExists` says whether a template id is in the library.
 */
export function destructiveDesignCall(
  name: string,
  given: Record<string, unknown>,
  doc: ArtboardDocument,
  start: ArtboardDocument = doc,
  templateExists: (id: string) => boolean = () => true,
): DestructiveNotice | null {
  const input = canonicalDesignInput(name, given)
  const startPages = new Set(start.pages.map((page) => page.id))
  /** the user's content from before the run still in the document */
  const userContent = () => {
    const now = contentIds(doc)
    return [...contentIds(start)].some((id) => now.has(id))
  }
  switch (name) {
    case 'design_apply': {
      const ops = (Array.isArray(input.ops) ? input.ops : []).filter(
        (op): op is Op => !!op && typeof op === 'object',
      )
      const pages = [...removedPages(doc, ops)].filter((i) =>
        startPages.has(doc.pages[i]!.id),
      ).length
      if (pages)
        return { kind: doc.kind === 'deck' ? 'delete-slides' : 'delete-pages', count: pages }
      // ids that exist now and were there before the run (unknown ids are refused anyway)
      const now = allIds(doc)
      const before = allIds(start)
      const elements = new Set(
        ops
          .filter((op) => op.op === 'removeElement')
          .map((op) => op.id)
          .filter((id): id is string => typeof id === 'string' && now.has(id) && before.has(id)),
      ).size
      return elements >= LARGE_ELEMENT_COUNT
        ? { kind: 'delete-content', count: elements, unit: 'elements' }
        : null
    }
    case 'write_design':
    case 'write_content':
      return hasContent(doc) && userContent() ? { kind: 'replace-document' } : null
    case 'apply_template':
      // a video takes a template whole (docs/spec/video.md, 1)
      return (input.sampleContent === true || resolveKind(doc) === 'video') &&
        typeof input.id === 'string' &&
        templateExists(input.id) &&
        hasContent(doc) &&
        userContent()
        ? { kind: 'replace-document' }
        : null
    default:
      return null
  }
}
