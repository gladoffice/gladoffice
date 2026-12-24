// SPDX-License-Identifier: Apache-2.0
// Dates kept as text group by the Region's order of day and month
import { afterEach, expect, it } from 'vitest'
import { parseDateParts } from '../src/domain/pivot-grouping'
import { DEFAULT_SHORT_DATE, setSystemShortDate } from '../src/shared/short-date'

afterEach(() => setSystemShortDate(DEFAULT_SHORT_DATE))

it('a date text is read in the order of the Region', () => {
  expect(parseDateParts('03/04/2026')).toEqual({ year: 2026, month: 3 })
  expect(parseDateParts('24/12/2026')).toBeNull()
  expect(parseDateParts('3/45/2026')).toBeNull()
  setSystemShortDate('dd/mm/yyyy')
  expect(parseDateParts('03/04/2026')).toEqual({ year: 2026, month: 4 })
  expect(parseDateParts('24.12.2026')).toEqual({ year: 2026, month: 12 })
  expect(parseDateParts('24.13.2026')).toBeNull()
  // a year of two digits, in Excel's window
  expect(parseDateParts('3.4.26')).toEqual({ year: 2026, month: 4 })
  expect(parseDateParts('3.4.98')).toEqual({ year: 1998, month: 4 })
  expect(parseDateParts('10.11.12.13')).toBeNull()
})
