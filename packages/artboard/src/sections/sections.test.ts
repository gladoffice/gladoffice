// SPDX-License-Identifier: Apache-2.0
// Sections (docs/spec/editors.md, Slides rail and views).
import { describe, expect, it } from 'vitest'
import { createDocument, createPage } from '../utils/factory'
import { addSection, moveSection, removeSection, sectionRanges } from './sections'

function deck(n: number) {
  const doc = createDocument({ width: 1920, height: 1080 })
  while (doc.pages.length < n) doc.pages.push(createPage())
  return doc
}

describe('sections', () => {
  it('a first section takes the slides before it; ranges run to the next start', () => {
    const doc = deck(5)
    const b = addSection(doc, 2, 'Results')
    expect(doc.sections!.map((s) => s.name)).toEqual(['Default Section', 'Results'])
    expect(sectionRanges(doc).map((r) => r.pages)).toEqual([
      [0, 1],
      [2, 3, 4],
    ])
    addSection(doc, 4, 'Close')
    expect(sectionRanges(doc).map((r) => r.pages)).toEqual([[0, 1], [2, 3], [4]])
    // moving Results down puts its slides after Close
    const ids = doc.pages.map((p) => p.id)
    moveSection(doc, b.id, 1)
    expect(doc.pages.map((p) => ids.indexOf(p.id))).toEqual([0, 1, 4, 2, 3])
    expect(sectionRanges(doc).map((r) => r.section.name)).toEqual([
      'Default Section',
      'Close',
      'Results',
    ])
  })

  it('removing a section joins its slides to the one before; with slides they go too', () => {
    const doc = deck(4)
    addSection(doc, 2, 'B')
    const first = doc.sections![0]!
    removeSection(doc, doc.sections![1]!.id)
    expect(sectionRanges(doc).map((r) => r.pages)).toEqual([[0, 1, 2, 3]])
    addSection(doc, 2, 'B')
    removeSection(doc, doc.sections!.find((s) => s.name === 'B')!.id, true)
    expect(doc.pages).toHaveLength(2)
    removeSection(doc, first.id)
    expect(doc.sections).toBeUndefined()
  })
})
