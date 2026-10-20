// SPDX-License-Identifier: MIT
// Templates per style of the picker (docs/spec/template-semantics.md, Styles and looks).
import { describe, expect, it } from 'vitest'
import { styleCoverage } from '../tools/style-coverage.mjs'

describe('style coverage', () => {
  it('counts the templates of every style, first places and categories without templates', () => {
    const report = styleCoverage(
      [
        { category: 'poster', styles: ['woodcut', 'ukiyo-e'] },
        { category: 'card', styles: ['ukiyo-e'] },
        { category: 'card', styles: ['not-a-style'] },
        { category: 'logo' },
      ],
      [
        { id: 'woodcut', en: 'Woodcut', category: 'printmaking/relief-print' },
        { id: 'ukiyo-e', en: 'Ukiyo-e', category: 'printmaking/japanese-woodblock' },
        { id: 'swiss', en: 'Swiss', category: 'graphic-design/modernist-graphic' },
      ],
      [
        {
          id: 'printmaking',
          name: { en: 'Printmaking' },
          children: [
            { id: 'relief-print', name: { en: 'Relief' } },
            { id: 'japanese-woodblock', name: { en: 'Japanese woodblock' } },
          ],
        },
        {
          id: 'graphic-design',
          name: { en: 'Graphic design' },
          children: [{ id: 'modernist-graphic', name: { en: 'Modernist' } }],
        },
      ],
    )
    expect(report.templates).toBe(4)
    expect(report.withStyles).toBe(3)
    expect(report.withTemplates).toEqual({ 1: 2, 3: 0, 10: 0 })
    expect(report.table.map((r) => [r.id, r.templates, r.first])).toEqual([
      ['ukiyo-e', 2, 1],
      ['woodcut', 1, 1],
      ['swiss', 0, 0],
    ])
    expect(
      report.categories.find((c: { id: string }) => c.id === 'graphic-design/modernist-graphic'),
    ).toEqual({
      id: 'graphic-design/modernist-graphic',
      name: 'Graphic design / Modernist',
      styles: 1,
      withTemplates: 0,
      templates: 0,
    })
  })
})
