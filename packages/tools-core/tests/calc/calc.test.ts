// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from 'vitest'
import {
  calculate,
  calculateSoFar,
  changeSign,
  exact,
  loanFromAmount,
  loanFromPayment,
  numbersIn,
  percentChange,
  percentOf,
  priceLess,
  readNumber,
  termInMonths,
  whatPercent,
  writeNumber,
  type Exact,
} from '../../src/calc'

function result(expression: string, locale = 'en'): string {
  const all = calculate(expression, locale)
  return all.ok ? writeNumber(all.value, locale) : all.error
}
const text = (value: Exact | null) => value && writeNumber(value, 'en', { grouped: false })

describe('expressions', () => {
  test.each([
    ['0.1 + 0.2', '0.3'],
    ['1 - 0.9', '0.1'],
    ['1 ÷ 3 × 3', '1'],
    ['2 + 3 × 4', '14'],
    ['(2 + 3) × 4', '20'],
    ['10 − 4 − 3', '3'],
    ['24 / 4 / 2', '3'],
    ['-5 + 3', '-2'],
    ['5 − −3', '8'],
    ['2(3 + 4)(1 + 1)', '28'],
    ['.5 + 5.', '5.5'],
    ['1.5e3 + 1', '1,501'],
    ['0 × −5', '0'],
    ['99999999999999999999 + 1', '100,000,000,000,000,000,000'],
    ['1 / 3', `0.${'3'.repeat(30)}`],
    ['2 / 3', `0.${'6'.repeat(29)}7`],
  ])('%s = %s', (expression, expected) => expect(result(expression)).toBe(expected))

  test.each([
    ['200 + 10%', '220'],
    ['200 − 10 %', '180'],
    ['200 × 10%', '20'],
    ['200 / 10%', '2,000'],
    ['50%', '0.5'],
    ['100 + 10% + 10%', '121'],
    ['100 + 50 + 10%', '165'],
    ['200 + 10% × 2', '200.2'],
    ['5 × (100 + 10%)', '550'],
  ])('a percentage after + or − is of what is left of it: %s = %s', (expression, expected) =>
    expect(result(expression)).toBe(expected),
  )

  test.each([
    ['', 'empty'],
    [' = ', 'empty'],
    ['12 +', 'incomplete'],
    ['(', 'incomplete'],
    ['5 / 0', 'divisionByZero'],
    ['5 / (3 − 3)', 'divisionByZero'],
    ['two', 'unreadable'],
    ['2 3', 'unreadable'],
    ['2 + 3)', 'unreadable'],
    ['()', 'unreadable'],
    ['1.2.3', 'unreadable'],
    ['1e99999', 'unreadable'],
    ['1'.repeat(1001), 'tooLong'],
  ])('%j is %s', (expression, error) => expect(result(expression)).toBe(error))

  test.each([
    ['12 + 3 ×', '15'],
    ['12 × (', '12'],
    ['−', 'empty'],
    ['5 / 0 +', 'divisionByZero'],
  ])('so far %j is %s', (expression, expected) => {
    const all = calculateSoFar(expression, 'en')
    expect(all.ok ? writeNumber(all.value, 'en') : all.error).toBe(expected)
  })

  test('a bracket left open closes at the end', () => expect(result('2 × (3 + 4')).toBe('14'))

  test('pasted text: other signs, digits, direction marks and equals signs', () => {
    expect(result('=12*3')).toBe('36')
    expect(result('12 x 3 =')).toBe('36')
    expect(result('（１２＋３）×２')).toBe('30')
    expect(result('١٢٫٥ × ٢')).toBe('25')
    expect(result('\u200e-5\u200e + 3')).toBe('-2')
    expect(result('1\u00a0234\u202f567 + 1')).toBe('1,234,568')
  })

  test('a thousand brackets and a huge product end quickly', () => {
    expect(result('('.repeat(999) + '1')).toBe('1')
    expect(result(`${'9e999*'.repeat(160)}1`)).toMatch(/e\d+$/)
  })
})

describe('numbers of a language', () => {
  test.each([
    ['1,234', 'en', '1234'],
    ['1,234', 'de', '1.234'],
    ['1.234', 'de', '1234'],
    ['1.234', 'en', '1.234'],
    ['0.125', 'de', '0.125'],
    ['1.5', 'de', '1.5'],
    ['1,5', 'en', '1.5'],
    ['1.234,5', 'en', '1234.5'],
    ['1,234.5', 'de', '1234.5'],
    ['1,23,456.7', 'hi', '123456.7'],
    ['1 234,5', 'fr', '1234.5'],
    ['1.5', 'fr', '1.5'],
    ["1'234.5", 'en', '1234.5'],
    ['−3,5 %', 'de', '-3.5'],
    ['١٫٢٥٠', 'de', '1.25'],
    ['١٬٢٥٠٫٥', 'de', '1250.5'],
    ['1.234٫5', 'de', '1234.5'],
  ])('%s in %s is %s', (typed, locale, expected) =>
    expect(text(readNumber(typed, locale))).toBe(expected),
  )

  test.each([
    ['1.234', 'en', 'de', '1,234'],
    ['1,234', 'en', 'de', '1234'],
    ['1.234', 'de', 'fr', '1234'],
    ['1.5e-12 × (2 + 0.50)', 'en', 'de', '1,5e-12 × (2 + 0,5)'],
    ['12 ÷', 'en', 'de', '12 ÷'],
    ['1.2.3', 'en', 'de', '1.2.3'],
    ['١٢٫٥', 'ar', 'en', '12.5'],
  ])('%s of %s in %s is %s', (typed, from, to, expected) =>
    expect(numbersIn(typed, from, to)).toBe(expected),
  )

  test.each(['', '-', 'a', '1,2,3', '1.234.5,6', '1.5,6', '1+2', '1٫2٫345'])(
    '%j is no number',
    (typed) => expect(readNumber(typed, 'en')).toBeNull(),
  )

  test('a result is written with the signs of the language', () => {
    const value = exact('1234567.25')
    expect(writeNumber(value, 'en')).toBe('1,234,567.25')
    expect(writeNumber(value, 'de')).toBe('1.234.567,25')
    expect(writeNumber(value, 'hi')).toBe('12,34,567.25')
    expect(writeNumber(value, 'de', { grouped: false })).toBe('1234567,25')
    expect(writeNumber(exact('1013.4'), 'en', { places: 2 })).toBe('1,013.40')
    expect(writeNumber(exact('-0.001'), 'en', { places: 2 })).toBe('0.00')
  })

  test.each([
    ['1e30', '1e30'],
    ['123456789012345678901234567890', '123456789012345678901234567890'],
    ['0.000000001', '0.000000001'],
    ['0.00000000012', '1.2e-10'],
    ['-9.99e-20', '-9.99e-20'],
  ])('%s is written %s', (typed, expected) => expect(text(exact(typed))).toBe(expected))

  test('rounding up may add a digit', () => {
    expect(writeNumber(exact('9.999'), 'en', { digits: 3 })).toBe('10')
    expect(writeNumber(exact('9.999e40'), 'en', { digits: 3 })).toBe('1e41')
    expect(writeNumber(exact('9.999e-20'), 'en', { digits: 3 })).toBe('1e-19')
  })

  test('what is written can be read again', () => {
    for (const locale of ['en', 'de', 'fr', 'ar', 'hi', 'es', 'pl'])
      for (const number of ['1234.567', '-1234567.5', '1234', '1.5e-40', '2e35'])
        for (const grouped of [true, false])
          expect(text(readNumber(writeNumber(exact(number), locale, { grouped }), locale))).toBe(
            text(exact(number)),
          )
  })
})

test.each([
  ['', '−'],
  ['−', ''],
  ['12', '−12'],
  ['−12', '12'],
  ['5 + 1.5', '5 + −1.5'],
  ['5+−1.5', '5+1.5'],
  ['5−3', '5−−3'],
  ['5−−3', '5−3'],
  ['2×(10%', '2×(−10%'],
  ['(2+3)', '(2+3)'],
  ['12٫5', '−12٫5'],
  ['3 × ١٢٫٥', '3 × −12٫5'],
])('the sign key makes %j into %j', (before, after) => expect(changeSign(before)).toBe(after))

describe('percent', () => {
  test('x % of y', () => expect(text(percentOf(exact(15), exact(80)))).toBe('12'))
  test('x is what % of y', () => {
    expect(text(whatPercent(exact(12), exact(80)))).toBe('15')
    expect(whatPercent(exact(12), exact(0))).toBeNull()
  })
  test('change from x to y', () => {
    expect(text(percentChange(exact(80), exact(100)))).toBe('25')
    expect(text(percentChange(exact(100), exact(80)))).toBe('-20')
    expect(text(percentChange(exact(-10), exact(-5)))).toBe('50')
    expect(percentChange(exact(0), exact(5))).toBeNull()
  })
  test('price less x %', () => {
    const { price, saved } = priceLess(exact('59.90'), exact(20))
    expect([text(price), text(saved)]).toEqual(['47.92', '11.98'])
  })
})

describe('loan', () => {
  const money = (value: Exact) => writeNumber(value, 'en', { places: 2 })

  test('monthly payment and interest in all', () => {
    const loan = loanFromAmount(exact(200000), exact(6), 360)!
    expect(money(loan.payment)).toBe('1,199.10')
    expect(money(loan.total)).toBe('431,676.38')
    expect(money(loan.interest)).toBe('231,676.38')
  })
  test('without interest the amount is divided by the months', () => {
    const loan = loanFromAmount(exact(1200), exact(0), 12)!
    expect([money(loan.payment), money(loan.interest)]).toEqual(['100.00', '0.00'])
  })
  test('the other way gives the amount back', () => {
    const { payment } = loanFromAmount(exact(25000), exact('3.75'), 60)!
    expect(text(loanFromPayment(payment, exact('3.75'), 60)!.amount)).toBe('25000')
  })
  test('a term is whole months', () => {
    expect(termInMonths(exact('2.5'), 'years')).toBe(30)
    expect(termInMonths(exact(18), 'months')).toBe(18)
    for (const term of ['0', '-1', '0.3', '101'])
      expect(termInMonths(exact(term), 'years')).toBeNull()
  })
  test.each([
    [1000, 5, 0],
    [1000, 5, 1.5],
    [1000, 5, 1201],
    [1000, -1, 12],
    [1000, 1001, 12],
    [-1, 5, 12],
  ])('no loan of %d at %d %% over %d months', (amount, rate, months) => {
    expect(loanFromAmount(exact(amount), exact(rate), months)).toBeNull()
    expect(loanFromPayment(exact(amount), exact(rate), months)).toBeNull()
  })
})
