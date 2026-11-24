// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'
import { displayText, formatKind } from '../src/display-text'

describe('displayText', () => {
  it('formats like the grid and shifts only calendar dates in 1904 workbooks', () => {
    expect(displayText('x', undefined, false)).toBe('x')
    expect(displayText(true, undefined, false)).toBe('TRUE')
    expect(displayText(null, undefined, false)).toBe('')
    expect(displayText(1234.5, undefined, false)).toBe('1234.5')
    expect(displayText(0.256, '0.0%', false)).toBe('25.6%')
    expect(displayText(45000, 'm/d/yyyy', false)).toBe('3/15/2023')
    expect(displayText(45000, 'm/d/yyyy', true)).toBe('3/16/2027')
    expect(displayText(1.5, '[h]:mm', true)).toBe('36:00')
    expect(displayText(0.5, 'h:mm AM/PM', true)).toBe('12:00 PM')
  })
})

describe('formatKind', () => {
  it('names the kind of a pattern and calls an unparsable one an error', () => {
    expect(formatKind('General')).toBe('general')
    expect(formatKind('')).toBe('general')
    expect(formatKind('0.0%')).toBe('percent')
    expect(formatKind('m/d/yyyy')).toBe('date')
    expect(formatKind('h:mm')).toBe('time')
    expect(formatKind('#,##0.00')).toBe('grouped')
    expect(formatKind('0.00;;;;;')).toBe('error')
  })
})
