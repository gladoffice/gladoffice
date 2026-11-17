// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  checkTree,
  evaluate,
  evaluateTree,
  ExpressionError,
  parseExpression,
} from '../src/expression'

const error = (fn: () => unknown): ExpressionError => {
  try {
    fn()
  } catch (e) {
    if (e instanceof ExpressionError) return e
    throw e
  }
  throw new Error('no error')
}

describe('expression (docs/spec/editors/presentation.md, Interactive slides)', () => {
  it('formulas add, multiply, divide and group with parentheses', () => {
    expect(evaluate('price * qty * (1 - discount)', { price: 10, qty: 3, discount: 0.1 })).toBe(27)
    expect(evaluate('(a + b) / 4', { a: 2, b: 6 })).toBe(2)
    expect(evaluate('7 % 4 - -1')).toBe(4)
  })

  it('formulas call round, min, max, sum, abs and if', () => {
    expect(evaluate('round(2.5)')).toBe(3)
    expect(evaluate('round(1.23456, 2)')).toBe(1.23)
    expect(evaluate('min(3, 1, 2) + max(3, 1, 2)')).toBe(4)
    expect(evaluate('sum(1, 2, 3, 4)')).toBe(10)
    expect(evaluate('abs(-5)')).toBe(5)
    expect(evaluate('if(x > 10, 1, 2)', { x: 11 })).toBe(1)
    expect(evaluate('if(x > 10, 1, 2)', { x: 3 })).toBe(2)
    // the arm not taken is never evaluated
    expect(evaluate('if(x == 0, 0, 1 / x)', { x: 0 })).toBe(0)
  })

  it('typed minus, times and divide signs count as operators', () => {
    expect(evaluate('8 × 3 ÷ 4 − 1')).toBe(5)
  })

  it('a formula never runs code', () => {
    for (const src of [
      'constructor',
      'toString(1)',
      '__proto__',
      'a.b',
      'alert("x")',
      '[1]',
      '`x`',
      'x = 1',
      'Function("return 1")()',
    ])
      expect(() => evaluate(src, { a: 1, x: 1 })).toThrow(ExpressionError)
  })

  it('errors carry a code and the place or name', () => {
    expect(error(() => evaluate('')).code).toBe('empty')
    const syntax = error(() => evaluate('1 + * 2'))
    expect([syntax.code, syntax.detail]).toEqual(['syntax', 5])
    const name = error(() => evaluate('qty * 2'))
    expect([name.code, name.detail]).toEqual(['unknown-name', 'qty'])
    const fn = error(() => evaluate('floor2(1)'))
    expect([fn.code, fn.detail]).toEqual(['unknown-function', 'floor2'])
    expect(error(() => evaluate('abs(1, 2)')).code).toBe('arity')
    expect(error(() => evaluate('1 / 0')).code).toBe('not-finite')
    expect(error(() => evaluate('1'.repeat(201))).code).toBe('too-long')
    // a function the caller does not allow is unknown
    const tree = parseExpression('sqrt(4)')
    expect(checkTree(tree, new Set(), new Set(['round']))?.code).toBe('unknown-function')
    expect(checkTree(tree, new Set())).toBeUndefined()
    expect(evaluateTree(tree, {})).toBe(2)
  })
})
