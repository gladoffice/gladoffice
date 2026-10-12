// SPDX-License-Identifier: Apache-2.0
// Insert > Equation renders the typed LaTeX as MathML with {@html}: markup in the
// input must arrive escaped.
import { expect, it } from 'vitest'
import { latexToOmml, ommlToMathML } from '@gladoffice/docx-engine/math'

it('typed LaTeX never reaches the equation preview as markup', () => {
  for (const latex of [
    '\\text{<img src=x onerror=alert(1)>}',
    '<img src=x onerror=alert(1)>',
    'a<b',
    '\\mathrm{<svg onload=alert(1)>}',
  ]) {
    const mathml = ommlToMathML(`<m:oMath>${latexToOmml(latex)}</m:oMath>`)
    expect(mathml ?? '').not.toMatch(/<img|<svg/)
  }
})
