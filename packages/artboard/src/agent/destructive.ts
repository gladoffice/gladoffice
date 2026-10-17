// SPDX-License-Identifier: Apache-2.0
/**
 * Artboard calls the dock confirms first (docs/spec/ai.md, Confirming destructive
 * actions): removing pages or slides, removing many elements, and replacing every page
 * of a document that holds content. Read-only.
 */
import type { DestructiveNotice } from '@gladoffice/platform'
import { sectionRanges } from '../sections/sections'
import type { ArtboardDocument } from '../types'
import { holdsContent } from '../utils/take-template'

/** Removing this many elements in one batch is confirmed. */
export const LARGE_ELEMENT_COUNT = 10

type Op = Record<string, unknown>
const hasContent = (doc: ArtboardDocument) => doc.pages.some((page) => holdsContent(page.elements))

/** The pages a design_apply batch removes (removePage, removeSection with its slides). */
function removedPages(doc: ArtboardDocument, ops: Op[]): Set<number> {
  const removed = new Set<number>()
  const at = (ref: unknown) =>
    typeof ref === 'number' ? ref : doc.pages.findIndex((page) => page.id === ref)
  for (const op of ops) {
    if (op.op === 'removePage') {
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

export function destructiveDesignCall(
  name: string,
  input: Record<string, unknown>,
  doc: ArtboardDocument,
): DestructiveNotice | null {
  switch (name) {
    case 'design_apply': {
      const ops = (Array.isArray(input.ops) ? input.ops : []).filter(
        (op): op is Op => !!op && typeof op === 'object',
      )
      const pages = removedPages(doc, ops).size
      if (pages)
        return { kind: doc.kind === 'deck' ? 'delete-slides' : 'delete-pages', count: pages }
      const elements = new Set(ops.filter((op) => op.op === 'removeElement').map((op) => op.id))
        .size
      return elements >= LARGE_ELEMENT_COUNT ? { kind: 'delete-content', count: elements } : null
    }
    case 'write_design':
    case 'write_content':
      return hasContent(doc) ? { kind: 'replace-document' } : null
    case 'apply_template':
      return input.sampleContent === true && hasContent(doc) ? { kind: 'replace-document' } : null
    default:
      return null
  }
}
