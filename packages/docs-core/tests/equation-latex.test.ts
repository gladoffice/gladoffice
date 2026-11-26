// SPDX-License-Identifier: Apache-2.0
// Opening a file reads no LaTeX; it is read from the OMML on demand (docs/spec/equations.md, 2).
import { describe, expect, it } from 'vitest'
import { formulaLatex, inlineEquationNodeJson, inlineMathLatex } from '../src/editor/equation'

const OMML =
  '<m:oMath><m:f><m:num><m:r><m:t>a</m:t></m:r></m:num><m:den><m:r><m:t>b</m:t></m:r></m:den></m:f></m:oMath>'

describe('equation LaTeX on demand', () => {
  it('a formula from a file gives its LaTeX on demand', () => {
    expect(formulaLatex({ omml: OMML })).toBe('\\frac{a}{b}')
    expect(inlineMathLatex({ omml: OMML, latex: null })).toBe('\\frac{a}{b}')
    expect(formulaLatex(null)).toBeNull()
  })

  it('an editor-made formula keeps the LaTeX it was typed with', () => {
    const node = inlineEquationNodeJson('  \\tfrac{a}{b} ')
    expect(inlineMathLatex(node.attrs)).toBe('\\tfrac{a}{b}')
    expect(formulaLatex({ latex: 'x^2', omml: OMML })).toBe('x^2')
  })
})
