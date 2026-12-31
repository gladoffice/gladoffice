// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { ommlToLatex, ommlToMathML } from '../src/index'
import { latexToOmml } from '../src/parse'

/** small Word-style OMML, written by hand the way Word writes it */
const W_RPR =
  '<w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/><w:sz w:val="36"/></w:rPr>'
const r = (t: string, mPr = '') => `<m:r>${mPr}${W_RPR}<m:t>${t}</m:t></m:r>`
const P = '<m:rPr><m:sty m:val="p"/></m:rPr>'
const CTRL = `<m:ctrlPr>${W_RPR}</m:ctrlPr>`

const WORD = {
  fourier:
    `<m:oMath>${r('f')}<m:d><m:dPr>${CTRL}</m:dPr><m:e>${r('x')}</m:e></m:d>${r('=')}` +
    `<m:sSub><m:sSubPr>${CTRL}</m:sSubPr><m:e>${r('a')}</m:e><m:sub>${r('0')}</m:sub></m:sSub>${r('+')}` +
    `<m:nary><m:naryPr><m:chr m:val="∑"/><m:grow m:val="on"/>${CTRL}</m:naryPr><m:sub>${r('n=1')}</m:sub><m:sup>${r('∞')}</m:sup>` +
    `<m:e><m:func><m:funcPr>${CTRL}</m:funcPr><m:fName>${r('cos', P)}</m:fName><m:e><m:f><m:num>${r('nπx')}</m:num><m:den>${r('L')}</m:den></m:f></m:e></m:func></m:e></m:nary></m:oMath>`,
  limit:
    `<m:oMath><m:func><m:fName><m:limLow><m:e>${r('lim', P)}</m:e><m:lim>${r('n→∞')}</m:lim></m:limLow></m:fName>` +
    `<m:e><m:sSup><m:e><m:d><m:e>${r('1+')}<m:f><m:num>${r('1')}</m:num><m:den>${r('n')}</m:den></m:f></m:e></m:d></m:e><m:sup>${r('n')}</m:sup></m:sSup></m:e></m:func></m:oMath>`,
  cases:
    `<m:oMath><m:d><m:dPr><m:begChr m:val="{"/><m:endChr m:val=""/></m:dPr><m:e><m:eqArr>` +
    `<m:e>${r('x,&amp;x≥0')}</m:e><m:e>${r('-x,&amp;x&lt;0')}</m:e></m:eqArr></m:e></m:d></m:oMath>`,
  accentBar: `<m:oMath><m:acc><m:accPr><m:chr m:val="\u0305"/></m:accPr><m:e>${r('x')}</m:e></m:acc></m:oMath>`,
  linear: `<m:oMath><m:f><m:fPr><m:type m:val="lin"/></m:fPr><m:num>${r('a')}</m:num><m:den>${r('b')}</m:den></m:f></m:oMath>`,
  boxed: `<m:oMath><m:box><m:e>${r('x')}</m:e></m:box>${r('+')}<m:borderBox><m:e>${r('y')}</m:e></m:borderBox></m:oMath>`,
}

const visible = (mathml: string) => mathml.replace(/<[^>]*>/g, '').replace(/[\s\u2061\u2009]/g, '')

it('a run of ordinary text is bold or italic unless its property says no', () => {
  const text = (props: string) =>
    `<m:oMath><m:r><m:rPr><m:nor/></m:rPr><w:rPr>${props}</w:rPr><m:t>Note</m:t></m:r></m:oMath>`
  expect(ommlToMathML(text('<w:b/><w:i w:val="1"/>'))).toContain('bold;font-style:italic')
  for (const off of ['0', 'false', 'off']) {
    const plain = text(`<w:b w:val="${off}"/><w:i w:val="${off}"/>`)
    expect(ommlToMathML(plain)).toContain('<mtext>Note</mtext>')
    expect(ommlToLatex(plain)).toBe(String.raw`\text{Note}`)
  }
})

describe('ommlToLatex', () => {
  it("Word's equations read back as LaTeX that parses into the same formula", () => {
    for (const [name, xml] of Object.entries(WORD)) {
      const latex = ommlToLatex(xml)
      expect(latex, name).not.toBeNull()
      const again = `<m:oMath>${latexToOmml(latex!)}</m:oMath>`
      expect(visible(ommlToMathML(again)), name).toBe(visible(ommlToMathML(xml)))
    }
    expect(ommlToLatex(WORD.fourier)).toBe(
      String.raw`f\left( x \right) = a_0 + \sum_{n = 1}^\infty \cos \frac{n\pi x}{L}`,
    )
    expect(ommlToLatex(WORD.limit)).toBe(
      String.raw`\lim_{n\to \infty} {\left( 1 + \frac{1}{n} \right)}^n`,
    )
    expect(ommlToLatex(WORD.cases)).toBe(
      String.raw`\begin{cases}x, & x\ge 0 \\ -x, & x < 0\end{cases}`,
    )
    expect(ommlToLatex(WORD.accentBar)).toBe(String.raw`\bar{x}`)
  })

  it('a bold symbol is braced as a script: KaTeX refuses a_\\boldsymbol{0}', () => {
    expect(ommlToLatex(`<m:oMath>${latexToOmml('a_{\\boldsymbol{0}}')}</m:oMath>`)).toBe(
      'a_{\\boldsymbol{0}}',
    )
  })

  it('Unicode math letters read back as font commands', () => {
    expect(ommlToLatex(`<m:oMath>${r('ℝ')}${r('𝐯')}${r('𝒜')}</m:oMath>`)).toBe(
      String.raw`\mathbb{R}\mathbf{v}\mathcal{A}`,
    )
    expect(
      ommlToLatex(
        '<m:oMath><m:r><m:rPr><m:scr m:val="double-struck"/></m:rPr><m:t>E</m:t></m:r></m:oMath>',
      ),
    ).toBe(String.raw`\mathbb{E}`)
  })

  it('cancel directions and one-way phantoms read back as they were written', () => {
    for (const latex of [
      String.raw`\cancel{x}`,
      String.raw`\bcancel{x}`,
      String.raw`\xcancel{x}`,
      String.raw`\phantom{x}`,
      String.raw`\hphantom{x}`,
      String.raw`\vphantom{x}`,
    ])
      expect(ommlToLatex(`<m:oMath>${latexToOmml(latex)}</m:oMath>`)).toBe(latex)
  })

  it('upright words keep the spaces between them', () => {
    expect(ommlToLatex(`<m:oMath>${r('for all', P)}${r('x')}</m:oMath>`)).toBe(
      String.raw`\text{for all}x`,
    )
    expect(ommlToLatex(`<m:oMath>${r('x > y or', P)}${r('z')}</m:oMath>`)).toBe(
      String.raw`\text{x > y or}z`,
    )
    expect(ommlToLatex(`<m:oMath>${r('d', P)}${r('x')}</m:oMath>`)).toBe(String.raw`\mathrm{d}x`)
  })

  it('numeric character references are read as their characters', () => {
    const xml = `<m:oMath>${r('a&#8722;b&#x3C0;')}</m:oMath>`
    expect(ommlToLatex(xml)).toBe(String.raw`a - b\pi`)
    expect(visible(ommlToMathML(xml))).toBe('a−bπ')
  })

  it('tracked insertions and content controls keep their content, deletions go', () => {
    const xml =
      `<m:oMath>${r('a=')}<w:ins w:id="1">${r('b+')}</w:ins><w:del w:id="2">${r('c+')}</w:del>` +
      `<w:moveFrom w:id="3">${r('m')}</w:moveFrom><w:sdt><w:sdtPr><w:id w:val="4"/></w:sdtPr>` +
      `<w:sdtContent>${r('d')}</w:sdtContent></w:sdt><m:sSup><m:e>${r('x')}</m:e>` +
      `<m:sup><w:moveTo w:id="5">${r('2')}</w:moveTo></m:sup></m:sSup></m:oMath>`
    expect(ommlToLatex(xml)).toBe('a = b + dx^2')
    expect(visible(ommlToMathML(xml))).toBe('a=b+dx2')
  })

  it('gives null for what is not one formula', () => {
    expect(ommlToLatex('<w:p/>')).toBeNull()
    expect(ommlToLatex(`${WORD.linear}${WORD.linear}`)).toBeNull()
  })
})

describe('ommlToMathML', () => {
  it('a space of a run is drawn, but not after a comma or beside an operator', () => {
    const SPACE = '<mspace width="0.22em"/>'
    const math = (body: string) => ommlToMathML(`<m:oMath>${body}</m:oMath>`)
    expect(math(r('1 a'))).toContain(`<mn>1</mn>${SPACE}<mi>a</mi>`)
    expect(math(r('b, a'))).toContain('<mo>,</mo><mi>a</mi>')
    expect(math(r('b,') + r(' a'))).toContain(`<mo>,</mo>${SPACE}<mi>a</mi>`)
    expect(math(r(' for all ', P))).toContain(`${SPACE}<mi>for all</mi>${SPACE}`)
    expect(math(r('b,') + r('  ', P) + r('a'))).toContain('<mo>,</mo><mi>a</mi>')
    for (const sign of ['&lt;', '·', '*', ':', '⇐'])
      expect(math(r(`b ${sign} a`)), sign).not.toContain('mspace')
    expect(math(r('n! a'))).toContain(`<mo>!</mo>${SPACE}<mi>a</mi>`)
    expect(math(r(' if  x ', '<m:rPr><m:nor/></m:rPr>'))).toContain(
      '<mtext>\u00a0if\u00a0\u00a0x\u00a0</mtext>',
    )
  })

  it('capital Greek is upright and a function name is followed by a thin space', () => {
    const mathml = ommlToMathML(
      `<m:oMath>${latexToOmml(String.raw`\Gamma \gamma \sin x`)}</m:oMath>`,
    )
    expect(mathml).toContain('<mi mathvariant="normal">Γ</mi><mi>γ</mi>')
    expect(mathml).toContain('<mi>sin</mi></mrow><mo>\u2061</mo><mspace width="0.1667em"/>')
    // no space before a bracketed argument
    expect(ommlToMathML(`<m:oMath>${latexToOmml(String.raw`\sin(x)`)}</m:oMath>`)).not.toContain(
      '<mspace',
    )
  })

  it('an equation array aligns its rows at the & marks', () => {
    const mathml = ommlToMathML(
      `<m:oMath>${latexToOmml(String.raw`\begin{aligned} a &= b \\ c &= d \end{aligned}`)}</m:oMath>`,
    )
    expect(mathml).toContain(
      '<mtd style="text-align:right;padding-left:0;padding-right:0"><mrow><mi>a</mi></mrow></mtd>',
    )
    expect(mathml).toContain(
      '<mtd style="text-align:left;padding-left:0;padding-right:0"><mrow><mo>=</mo><mi>b</mi></mrow></mtd>',
    )
    expect(mathml).not.toContain('&amp;')
    expect(ommlToMathML(WORD.cases)).toContain('text-align:left')
  })

  it('the equation takes the size of its runs', () => {
    expect(ommlToMathML(WORD.fourier)).toMatch(/^<math display="block" style="font-size:18pt">/)
    expect(ommlToMathML('<m:oMath><m:r><m:t>x</m:t></m:r></m:oMath>')).toMatch(
      /^<math display="block"><mrow>/,
    )
  })

  it('n-ary limits below move to the side inline', () => {
    const mathml = ommlToMathML(WORD.fourier)
    expect(mathml).toContain(
      '<munderover><mo largeop="true" movablelimits="true" stretchy="false">∑</mo>',
    )
    const integral = ommlToMathML(`<m:oMath>${latexToOmml(String.raw`\int_0^1 x`)}</m:oMath>`)
    expect(integral).toContain(
      '<msubsup><mo largeop="true" movablelimits="false" stretchy="false">∫</mo>',
    )
  })

  it('draws a linear fraction as a slash and a box as its content', () => {
    expect(ommlToMathML(WORD.linear)).toContain('<mi>a</mi></mrow><mo>/</mo><mrow><mi>b</mi>')
    expect(ommlToMathML(WORD.boxed)).toContain('border-top:0.06em solid')
  })
})
