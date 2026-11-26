// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { format } from '@gladoffice/i18n'
import { latexToOmml } from '@gladoffice/math-latex/parse'
import { latexErrorMessage, latexErrorsEn } from '../src/latex-errors/index'

/** one formula for each LatexError code */
const BROKEN: Record<string, string> = {
  'unknown-command': 'a + \\foo{b}',
  'unknown-environment': '\\begin{foo} x \\end{foo}',
  'missing-close-brace': 'x^{2',
  'missing-close-bracket': '\\sqrt[3{x}',
  'missing-right': '\\left( x',
  'unexpected-close-brace': 'x}',
  'unexpected-right': 'x \\right)',
  'mismatched-end': '\\begin{matrix} x \\end{pmatrix}',
  'missing-end': '\\begin{matrix} x',
  'missing-argument': '\\frac{1}',
  'bad-delimiter': '\\left\\foo x \\right)',
  'unexpected-character': 'x # y',
}

function thrown(latex: string): unknown {
  try {
    latexToOmml(latex)
  } catch (e) {
    return e
  }
  throw new Error(`${latex} was read`)
}

describe('LaTeX error messages', () => {
  it('every LaTeX error code has a message with its place', () => {
    for (const [code, latex] of Object.entries(BROKEN)) {
      const error = thrown(latex) as { code: string; pos: number }
      expect(error.code, latex).toBe(code)
      const { key, params } = latexErrorMessage(error, latex)
      expect(key, code).not.toBe('unreadable')
      const text = format(latexErrorsEn[key], params, 'en')
      expect(text, code).toContain(`character ${params.n}`)
      expect(params.n, code).toBe(error.pos + 1)
    }
    const { key, params } = latexErrorMessage(thrown('a + \\foo{b}'), 'a + \\foo{b}')
    expect(format(latexErrorsEn[key], params, 'en')).toBe('Unknown command “\\foo” at character 5.')
  })

  it('counts characters as the user sees them, and falls back without a place', () => {
    const latex = '𝑥 + \\foo'
    expect(latexErrorMessage(thrown(latex), latex).params.n).toBe(5)
    expect(latexErrorMessage(new Error('x'), 'x').key).toBe('unreadable')
  })
})
