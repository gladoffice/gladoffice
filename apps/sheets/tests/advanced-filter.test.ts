// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { BooleanNumber } from '@univerjs/core'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadSheetsStrings } from '../src/renderer/i18n/strings'

import { buildCustomFilters } from '../src/renderer/dialog-models'

// The module translator defaults to zh, which loads on demand like every language.
beforeAll(() => loadSheetsStrings('zh'))

describe('buildCustomFilters', () => {
  it('maps two conditions with the and flag and operator values', () => {
    expect(
      buildCustomFilters(true, [
        { operator: 'greaterThanOrEqual', val: '10' },
        { operator: 'lessThan', val: '20' },
      ]),
    ).toEqual({
      and: BooleanNumber.TRUE,
      customFilters: [
        { val: '10', operator: 'greaterThanOrEqual' },
        { val: '20', operator: 'lessThan' },
      ],
    })
  })

  it('omits the and flag for OR pairs and single conditions', () => {
    expect(
      buildCustomFilters(false, [
        { operator: 'notEqual', val: 'x' },
        { operator: 'greaterThan', val: '3' },
      ]),
    ).toEqual({
      customFilters: [
        { val: 'x', operator: 'notEqual' },
        { val: '3', operator: 'greaterThan' },
      ],
    })
    expect(buildCustomFilters(true, [{ operator: 'lessThanOrEqual', val: '5' }])).toEqual({
      customFilters: [{ val: '5', operator: 'lessThanOrEqual' }],
    })
  })

  it('drops the explicit equal operator (numeric-only in Univer; OOXML default)', () => {
    expect(buildCustomFilters(true, [{ operator: 'equal', val: 'East' }])).toEqual({
      customFilters: [{ val: 'East' }],
    })
  })

  it('rejects zero and more-than-two conditions', () => {
    expect(() => buildCustomFilters(true, [])).toThrow(/至少需要一个条件/)
    expect(() =>
      buildCustomFilters(true, [
        { operator: 'equal', val: '1' },
        { operator: 'equal', val: '2' },
        { operator: 'equal', val: '3' },
      ]),
    ).toThrow(/最多支持两个条件/)
  })
})
