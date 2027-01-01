// SPDX-License-Identifier: Apache-2.0
// The calculator's expressions (docs/spec/tools.md, Calculator): read and worked out here, nothing
// is ever executed. @gladoffice/platform/expression computes in binary numbers and reads `%` as
// the remainder, so it does not fit.
import { add, divide, exact, isZero, multiply, negate, type Exact } from './exact'
import { plainDigits, plainText, readDigits } from './numbers'

/** incomplete: a number is still to come (`12 +`), which is no mistake while one types */
export type CalculationError = 'empty' | 'incomplete' | 'divisionByZero' | 'unreadable' | 'tooLong'

export type Calculation = { ok: true; value: Exact } | { ok: false; error: CalculationError }

const MAX_LENGTH = 1000

class Stop extends Error {
  readonly code: CalculationError
  constructor(code: CalculationError) {
    super(code)
    this.code = code
  }
}

const ONE = exact(1)
const HUNDREDTH = exact('0.01')

/** a value, and whether it is a percentage standing alone (`10 %`), which + and − take of the left side */
interface Part {
  value: Exact
  percent: boolean
}

class Reader {
  private at = 0
  private readonly text: string
  private readonly locale: string
  constructor(text: string, locale: string) {
    this.text = text
    this.locale = locale
  }

  whole(): Exact {
    const value = this.sum()
    if (this.peek()) throw new Stop('unreadable')
    return value
  }

  private peek(): string {
    while (/\s/.test(this.text[this.at] ?? '')) this.at++
    return this.text[this.at] ?? ''
  }

  private take(signs: string): string {
    const next = this.peek()
    if (!next || !signs.includes(next)) return ''
    this.at++
    return next
  }

  private sum(): Exact {
    let left = this.product().value
    for (let sign = this.take('+-'); sign; sign = this.take('+-')) {
      const { value, percent } = this.product()
      const right = sign === '-' ? negate(value) : value
      left = percent ? multiply(left, add(ONE, right)) : add(left, right)
    }
    return left
  }

  private product(): Part {
    let left = this.signed()
    for (;;) {
      // `2(3 + 4)` multiplies
      const sign = this.take('*/') || (this.peek() === '(' ? '*' : '')
      if (!sign) return left
      const { value } = this.signed()
      if (sign === '/' && isZero(value)) throw new Stop('divisionByZero')
      const result = sign === '/' ? divide(left.value, value) : multiply(left.value, value)
      left = { value: result, percent: false }
    }
  }

  private signed(): Part {
    const sign = this.take('+-')
    if (!sign) return this.operand()
    const { value, percent } = this.signed()
    return { value: sign === '-' ? negate(value) : value, percent }
  }

  private operand(): Part {
    let value: Exact
    if (this.take('(')) {
      value = this.sum()
      // a bracket left open at the end closes there
      if (!this.take(')') && this.peek()) throw new Stop('unreadable')
    } else {
      value = this.number()
    }
    let percent = false
    while (this.take('%')) {
      value = multiply(value, HUNDREDTH)
      percent = true
    }
    return { value, percent }
  }

  private number(): Exact {
    if (!this.peek()) throw new Stop('incomplete')
    const [text] = /^[\d.,٫]*(?:e[+-]?\d+)?/i.exec(this.text.slice(this.at))!
    const value = readDigits(text, this.locale)
    if (!value) throw new Stop('unreadable')
    this.at += text.length
    return value
  }
}

/** What an expression comes to, its numbers read as `locale` writes them. */
export function calculate(expression: string, locale: string): Calculation {
  if (expression.length > MAX_LENGTH) return { ok: false, error: 'tooLong' }
  // text is often copied with its equals sign
  const text = plainText(expression).replace(/^=|=$/g, '').trim()
  if (!text) return { ok: false, error: 'empty' }
  try {
    return { ok: true, value: new Reader(text, locale).whole() }
  } catch (error) {
    if (error instanceof Stop) return { ok: false, error: error.code }
    throw error
  }
}

/** What it comes to so far, while one types: `12 + 3 ×` is 15 until its last number is there. */
export const calculateSoFar = (expression: string, locale: string): Calculation =>
  calculate(expression.replace(/[\s+\-−×÷*/(]+$/, ''), locale)

/** The expression with the sign of its last number changed, as the ± key does. */
export function changeSign(typed: string): string {
  const expression = plainDigits(typed)
  const [number] = /(?:[\d.,٫](?:[\s\d.,٫'’]*[\d.,٫])?(?:e[+\-−]?\d+)?\s*%?)?$/i.exec(expression)!
  const before = expression.slice(0, expression.length - number.length)
  if (!number && /[)%]\s*$/.test(before)) return expression
  const signed = /(^|[(+\-−×÷*/])\s*[-−]\s*$/.exec(before)
  return signed ? before.slice(0, signed.index) + signed[1]! + number : `${before}−${number}`
}
