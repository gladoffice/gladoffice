// SPDX-License-Identifier: Apache-2.0
// Sections (docs/spec/editors.md, Slides rail and views): which slides each one holds.
import type { ArtboardDocument, Section } from '../types'
import { uid } from '../utils/id'

/** each section with the indexes of its slides, in deck order (dropping sections that lost their slide) */
export function sectionRanges(doc: Pick<ArtboardDocument, 'pages' | 'sections'>): {
  section: Section
  pages: number[]
}[] {
  const at = new Map(doc.pages.map((p, i) => [p.id, i]))
  const starts = (doc.sections ?? [])
    .filter((s) => at.has(s.start))
    .sort((a, b) => at.get(a.start)! - at.get(b.start)!)
  return starts.map((section, k) => {
    // the first section starts at slide 1
    const from = k === 0 ? 0 : at.get(section.start)!
    const to = k + 1 < starts.length ? at.get(starts[k + 1]!.start)! : doc.pages.length
    return { section, pages: Array.from({ length: to - from }, (_, i) => from + i) }
  })
}

/**
 * Before slides leave a section (deleted, or `moved` elsewhere; mutates `doc`): a section
 * whose first slide leaves starts at its next slide that stays. A deleted section's last
 * slide takes the section with it; a moved one carries it along.
 */
export function keepSections(doc: ArtboardDocument, leaving: Set<string>, moved = false): void {
  if (!doc.sections) return
  for (const { section, pages } of sectionRanges(doc)) {
    if (!leaving.has(section.start)) continue
    const next = pages.map((i) => doc.pages[i]!.id).find((id) => !leaving.has(id))
    if (next) section.start = next
    else if (!moved) doc.sections = doc.sections.filter((s) => s !== section)
  }
  if (!doc.sections.length) delete doc.sections
}

/** Add Section before slide `i` (mutates `doc`); the deck's first section if it has none */
export function addSection(doc: ArtboardDocument, i: number, name: string): Section {
  const sections = doc.sections ?? []
  const page = doc.pages[i] ?? doc.pages[0]!
  const section: Section = { id: uid(), name, start: page.id }
  // a deck's first section takes the slides before it, PowerPoint's Default Section
  if (!sections.length && i > 0)
    sections.push({ id: uid(), name: 'Default Section', start: doc.pages[0]!.id })
  doc.sections = [...sections.filter((s) => s.start !== page.id), section]
  return section
}

/** Remove Section: its slides join the section before (mutates `doc`) */
export function removeSection(doc: ArtboardDocument, id: string, withSlides = false): void {
  const ranges = sectionRanges(doc)
  const k = ranges.findIndex((r) => r.section.id === id)
  if (k < 0) return
  if (withSlides) {
    const gone = new Set(ranges[k]!.pages.map((i) => doc.pages[i]!.id))
    if (gone.size >= doc.pages.length) return
    doc.pages = doc.pages.filter((p) => !gone.has(p.id))
  }
  const rest = (doc.sections ?? []).filter((s) => s.id !== id)
  // the next section takes over slide 1 when the first one goes
  if (k === 0 && rest.length && !withSlides) {
    const next = sectionRanges({ ...doc, sections: rest })[0]
    if (next) next.section.start = doc.pages[0]!.id
  }
  if (rest.length) doc.sections = rest
  else delete doc.sections
}

/** Move Section Up or Down: its slides move with it past the neighbouring section */
export function moveSection(doc: ArtboardDocument, id: string, by: -1 | 1): void {
  const ranges = sectionRanges(doc)
  const k = ranges.findIndex((r) => r.section.id === id)
  const j = k + by
  if (k < 0 || j < 0 || j >= ranges.length) return
  const order = [...ranges]
  ;[order[k], order[j]] = [order[j]!, order[k]!]
  const before = doc.pages
  doc.pages = order.flatMap((r) => r.pages.map((i) => before[i]!))
  // each section starts at its own first slide again
  for (const r of order) if (r.pages.length) r.section.start = before[r.pages[0]!]!.id
  doc.sections = order.map((r) => r.section)
}
