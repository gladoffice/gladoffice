// SPDX-License-Identifier: Apache-2.0
// docs/spec/template-semantics.md, date and time
import { expect, it } from 'vitest'
import { semanticDate } from './semantic-date'

it('a date of another calendar gives no datetime', () => {
  expect(semanticDate('24 ธันวาคม 2569', 'th')).toBeUndefined()
  expect(semanticDate('1405/10/03', 'fa')).toBeUndefined()
  expect(semanticDate('۱۴۰۵/۱۰/۰۳', 'fa')).toBeUndefined()
})

it('a Gregorian date gives one, in those languages too', () => {
  expect(semanticDate('24 ธันวาคม 2026', 'th')).toBe('2026-12-24')
  expect(semanticDate('2026/12/24', 'fa')).toBe('2026-12-24')
  expect(semanticDate('24 December 2026', 'en')).toBe('2026-12-24')
  // an old date stays one
  expect(semanticDate('14. Juli 1789', 'de')).toBe('1789-07-14')
})
