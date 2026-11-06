// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { EQUATION_PRESETS, equationSvg, mathml } from './equation'

describe('equations', () => {
  it('LaTeX becomes MathML through the Docs pipeline', () => {
    const out = mathml('x = \\frac{1}{2}')
    expect(out && 'mathml' in out ? out.mathml : '').toMatch(/<math[\s>][\s\S]*<mfrac>/)
    expect(mathml('  ')).toBeNull()
    for (const latex of EQUATION_PRESETS) expect(mathml(latex)).toHaveProperty('mathml')
  })

  // docs/spec/fonts.md, The math font
  it("the equation picture's SVG holds the math font face", () => {
    const face =
      '@font-face{font-family:"STIX Two Math";src:url(data:font/woff2;base64,d09GMg==) format("woff2")}'
    // the browser's own `math { font-family: math }` would skip the stack
    const out = mathml('x')
    const markup = out && 'mathml' in out ? out.mathml : ''
    expect(markup).toMatch(/^<math style="font-family:inherit"[\s>]/)
    const svg = equationSvg(markup, 30, 20, face)
    expect(svg).toContain(`<style>${face}</style>`)
    expect(svg).toContain(
      '<math xmlns="http://www.w3.org/1998/Math/MathML" style="font-family:inherit"',
    )
    expect(svg).toContain("font-family:'Cambria Math', 'STIX Two Math', serif")
    // no face: the device's Cambria Math draws it
    expect(equationSvg('<math><mi>x</mi></math>', 30, 20, '')).not.toContain('<style>')
  })
})
