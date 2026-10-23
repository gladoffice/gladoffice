// SPDX-License-Identifier: Apache-2.0
// `design apply-template` reports the text that found no slot, as the live editor and
// `design write` do (docs/spec/ai.md, Writing it out).
import { describe, expect, it } from 'vitest'
import { keepReport } from '../src/formats/design-templates'

describe('apply-template report', () => {
  it('lists unplaced texts with the remedy hint', () => {
    const detail = keepReport({
      pages: [],
      chosen: [],
      moved: 1,
      added: 0,
      placed: 2,
      unplaced: [{ page: 0, source: 0, to: 'notes', texts: ['Unplaced quote'] }],
    } as never)
    expect(detail).toMatchObject({
      keptContent: true,
      moved: 1,
      unplaced: [{ page: 0, to: 'notes', texts: ['Unplaced quote'] }],
    })
    expect(detail.hint).toMatch(/no slot/)
  })

  it('says nothing about unplaced text when everything found a slot', () => {
    const detail = keepReport({ pages: [], chosen: [], moved: 0, added: 0, placed: 2, unplaced: [] } as never)
    expect(detail).not.toHaveProperty('unplaced')
    expect(detail).not.toHaveProperty('hint')
  })
})
