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

  it('the library lists the categories in display order and covers every template', () => {
    expect(templateLibrary.categories).toEqual(TEMPLATE_CATEGORIES.map((c) => c.id))
    const ids = new Set(templateLibrary.categories)
    expect(TEMPLATE_INDEX.filter((t) => !ids.has(t.category))).toEqual([])
    expect(categoryLabel('poster')).toBe('Poster')
  })
})
