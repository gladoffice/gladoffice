// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * The Formulas tab's category buttons opened the same unfiltered
 * catalog. They now pass a catalog category, so the categories they advertise
 * have to exist in the catalog (and Financial has to carry real functions).
 * Modified by GladOffice.
 */
import { describe, expect, it } from 'vitest'

import { FUNCTION_CATEGORIES } from '../src/chrome/commands'
import { CATEGORY_LABELS, FALLBACK_CATALOG } from '../src/chrome/function-fallback'

const catalogCategories = new Set<string>(FALLBACK_CATALOG.map((spec) => spec.category))
/** Categories the ribbon buttons ask the dialog to open on */
const requestedCategories = FUNCTION_CATEGORIES.map(([, , category]) => category)

describe('Formulas category buttons', () => {
  it('every ribbon category button asks for a real catalog category (or All)', () => {
    expect(requestedCategories.length).toBe(7)
    for (const cat of requestedCategories) {
      expect(cat === 'All' || catalogCategories.has(cat)).toBe(true)
    }
  })

  it('the buttons no longer all open the same unfiltered list', () => {
    const filtered = requestedCategories.filter((c) => c !== 'All')
    expect(new Set(filtered).size).toBe(filtered.length)
    expect(filtered.length).toBeGreaterThanOrEqual(6)
  })

  it('Financial resolves to actual financial functions', () => {
    for (const fn of ['PMT', 'NPV', 'IRR']) {
      expect(FALLBACK_CATALOG.find((spec) => spec.name === fn)?.category).toBe('Financial')
    }
  })

  it('every catalog category has a display label', () => {
    for (const cat of catalogCategories) {
      expect(CATEGORY_LABELS[cat as keyof typeof CATEGORY_LABELS]).toMatch(/^dlgFnCat/)
    }
  })
})
