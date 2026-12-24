// SPDX-License-Identifier: Apache-2.0
import type { ArtboardDocument, Page } from '@gladoffice/artboard/model'
import { scaleInternals } from '@gladoffice/artboard/utils/resize'

/** the slide sides PowerPoint opens, 1 to 56 in, in px of 6350 EMU */
const MIN_SIDE = 144
const MAX_SIDE = 8064

/**
 * The document as PowerPoint can hold it: scaled as a whole when a side is under 1 in or over
 * 56 in, as the PDF export does past 200 in; itself when it fits (docs/spec/pptx-mapping.md,
 * Decisions 1). For an export: a save onto an opened deck keeps that file's size.
 */
export function inSlideSize(doc: ArtboardDocument): ArtboardDocument {
  const [short, long] = [Math.min(doc.width, doc.height), Math.max(doc.width, doc.height)]
  if (short >= MIN_SIDE && long <= MAX_SIDE) return doc
  if (long / short > MAX_SIDE / MIN_SIDE)
    throw new Error(
      'PowerPoint has no slide this long and narrow: one side is over 56 times the other',
    )
  const s = short < MIN_SIDE ? MIN_SIDE / short : MAX_SIDE / long
  const copy = structuredClone(doc)
  copy.width *= s
  copy.height *= s
  const scale = (page: Page) => {
    // as the children of one group: no element is anchored to an edge or the middle on its own
    scaleInternals({ type: 'group', children: page.elements } as never, s)
    for (const comment of page.comments ?? []) place(comment)
  }
  const place = (at: { x: number; y: number }) => {
    at.x *= s
    at.y *= s
  }
  copy.pages.forEach(scale)
  copy.masters?.forEach((master) => scale(master.page))
  for (const box of copy.layouts?.flatMap((layout) => layout.placeholders) ?? []) {
    place(box)
    box.width *= s
    box.height *= s
    box.fontSize *= s
  }
  for (const guide of copy.guides ?? []) guide.pos *= s
  return copy
}
