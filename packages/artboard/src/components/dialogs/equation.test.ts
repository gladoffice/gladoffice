// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { EQUATION_PRESETS, mathml } from './equation'

describe('equations', () => {
  it('LaTeX becomes MathML through the Docs pipeline', () => {
    const out = mathml('x = \\frac{1}{2}')
    expect(out && 'mathml' in out ? out.mathml : '').toMatch(/<math[\s>][\s\S]*<mfrac>/)
    expect(mathml('  ')).toBeNull()
    for (const latex of EQUATION_PRESETS) expect(mathml(latex)).toHaveProperty('mathml')
  })
})
