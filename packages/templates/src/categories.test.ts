// SPDX-License-Identifier: MIT
import { TEST_INDEX as TEMPLATE_INDEX } from './test-catalog'
import { describe, expect, it } from 'vitest'
import { en } from '../../artboard/src/i18n/en'
import { TEMPLATE_CATEGORIES, categoryLabel } from './categories'
import { templateLibrary } from './index'

describe('template categories', () => {
  it('every category name is a UI string the artboard translates', () => {
    expect(TEMPLATE_CATEGORIES.map((c) => c.label).filter((l) => !(l in en))).toEqual([])
  })

  // owner decision, 2026-12-05 (docs/spec/editors/design.md, Templates panel)
  it('the doc category is called Printable page and the worksheet category Worksheet', () => {
    expect(categoryLabel('doc')).toBe('Printable page')
    expect(categoryLabel('worksheet')).toBe('Worksheet')
    expect(en['Printable page']).toBe('Printable page')
    expect(en.Worksheet).toBe('Worksheet')
  })

  it('the template library orders categories by catalogue counts, keeping canonical ties', () => {
    const counts = new Map<string, number>()
    for (const meta of templateLibrary.index)
      counts.set(meta.category, (counts.get(meta.category) ?? 0) + 1)
    const canonical: string[] = TEMPLATE_CATEGORIES.map((category) => category.id)
    const ordered = templateLibrary.categories!
    // a category without templates yet is left out: it has no catalogue to load
    expect(new Set(ordered)).toEqual(new Set(canonical.filter((id) => counts.has(id))))
    for (let i = 1; i < ordered.length; i++) {
      const [a, b] = [ordered[i - 1], ordered[i]]
      expect(counts.get(a) ?? 0).toBeGreaterThanOrEqual(counts.get(b) ?? 0)
      if (counts.get(a) === counts.get(b))
        expect(canonical.indexOf(a)).toBeLessThan(canonical.indexOf(b))
    }
    const ids = new Set(templateLibrary.categories)
    expect(TEMPLATE_INDEX.filter((t) => !ids.has(t.category))).toEqual([])
    expect(categoryLabel('poster')).toBe('Poster')
  })

  it('the quote category has its own key, apart from the quotation-mark shape', () => {
    expect(categoryLabel('quote')).toBe('Quote|template category')
    expect(en[categoryLabel('quote') as keyof typeof en]).toBeDefined()
    expect(en.Quote).toBe('Quote')
  })
})
