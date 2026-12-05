// SPDX-License-Identifier: Apache-2.0
// Dates in the interface language (docs/spec/shell.md, Dates are a shared field).
import { describe, expect, it } from 'vitest'
import {
  addDays,
  addMonths,
  firstWeekday,
  formatDate,
  fromIsoDate,
  isoDate,
  monthDays,
  monthTitle,
  parseDate,
  weekdayNames,
} from '../src/calendar'

describe('calendar', () => {
  it('starts the week on the language’s first day', () => {
    expect(firstWeekday('de')).toBe(1)
    expect(firstWeekday('en-US')).toBe(7)
    expect(weekdayNames('en-US', 7)[0]).toBe('Sun')
    expect(weekdayNames('en-GB', 1)[0]).toBe('Mon')
  })

  it('lays out whole weeks around the month', () => {
    // December 2026 starts on a Tuesday
    const days = monthDays(2026, 11, 1)
    expect(days.length % 7).toBe(0)
    expect(isoDate(days[0]!)).toBe('2026-11-30')
    expect(isoDate(days[1]!)).toBe('2026-12-01')
    expect(monthTitle('en', 2026, 11)).toBe('December 2026')
  })

  it('writes and reads a date in the language’s order', () => {
    expect(formatDate('2026-12-05', 'en-US')).toBe('12/05/2026')
    expect(formatDate('2026-12-05', 'de')).toBe('05.12.2026')
    expect(parseDate('12/5/2026', 'en-US')).toBe('2026-12-05')
    expect(parseDate('5.12.2026', 'de')).toBe('2026-12-05')
    expect(parseDate('2026/12/05', 'ja')).toBe('2026-12-05')
    expect(parseDate('2026-12-05', 'fr')).toBe('2026-12-05')
    expect(parseDate('05/12/26', 'fr')).toBe('2026-12-05')
    // Thai counts Gregorian years here, as the ISO value
    expect(parseDate(formatDate('2026-12-05', 'th'), 'th')).toBe('2026-12-05')
    // Arabic-Indic digits
    expect(parseDate('٥/١٢/٢٠٢٦', 'ar')).toBe('2026-12-05')
    for (const bad of ['31/02/2026', '2026-13-01', 'tomorrow', '1/2'])
      expect(parseDate(bad, 'fr')).toBeNull()
    expect(fromIsoDate('2026-02-30')).toBeNull()
  })

  it('moves by days and months', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonths('2026-01-15', -1)).toBe('2025-12-15')
  })
})
