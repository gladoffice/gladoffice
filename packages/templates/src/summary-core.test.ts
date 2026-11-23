// SPDX-License-Identifier: MIT
// The columnar summary and shelf files (docs/spec/architecture.md, Templates › Summary format).
import { describe, expect, it } from 'vitest'
import { decodeShelf, decodeSummary, encodeShelf, encodeSummary } from '../scripts/summary-core.mjs'

const metas = [
  { id: 'new', category: 'poster', tr: ['fr', 'zh'], importance: 70 },
  { id: 'mid', category: 'flyer', occasions: ['christmas'] },
  { id: 'old', category: 'poster', tr: ['fr', 'zh'], occasions: ['christmas'], importance: 40 },
]

describe('summary format', () => {
  it("the summary decodes to the catalogue's entries in its order", () => {
    const file = JSON.parse(JSON.stringify(encodeSummary(metas)))
    expect(decodeSummary(file)).toEqual(metas)
    // a template without a field has no key for it
    expect(Object.keys(decodeSummary(file)[1]!)).toEqual(['id', 'category', 'occasions'])
    expect(decodeSummary(encodeSummary([]))).toEqual([])
  })

  it('repeated summary values are stored once', () => {
    const file = encodeSummary(metas)
    expect(file.id).toEqual(['new', 'mid', 'old'])
    expect(file.category).toEqual({ v: ['poster', 'flyer'], i: [0, 1, 0] })
    expect(file.tr).toEqual({ v: [['fr', 'zh'], null], i: [0, 1, 0] })
    expect(file.occasions).toEqual({ v: [null, ['christmas']], i: [0, 1, 1] })
    expect(file.importance).toEqual([70, null, 40])
  })

  it('the shelf decodes to its cards by id, with id, category and translations from the summary', () => {
    const cards = [
      {
        id: 'old',
        name: 'Old',
        category: 'poster',
        width: 1080,
        height: 1350,
        palette: ['#111111', '#eeeeee'],
        tr: ['fr', 'zh'],
        i18n: { fr: { name: 'Ancien' }, zh: { name: '旧' } },
      },
      {
        id: 'new',
        name: 'New',
        category: 'poster',
        width: 1080,
        height: 1350,
        palette: ['#222222'],
        tr: ['fr', 'zh'],
        pageCount: 2,
      },
    ]
    const file = JSON.parse(JSON.stringify(encodeShelf(cards, metas)))
    // summary positions 0 and 2, as steps; no ids, categories or translations
    expect(file.at).toEqual([0, 2])
    expect(Object.keys(file)).not.toContain('id')
    expect(Object.keys(file)).not.toContain('category')
    expect(Object.keys(file)).not.toContain('tr')
    expect(file.width).toEqual({ v: [1080], i: [0, 0] })
    expect(file['i18n.fr']).toEqual([null, 'Ancien'])
    expect(decodeShelf(file, decodeSummary(encodeSummary(metas)))).toEqual(
      [...cards].sort((a, b) => (a.id < b.id ? -1 : 1)),
    )
  })

  it('a shelf card outside the summary is an error', () => {
    expect(() => encodeShelf([{ id: 'gone' }], metas)).toThrow(/gone/)
  })
})
