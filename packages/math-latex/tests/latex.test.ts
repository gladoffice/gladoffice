// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { LatexError, ommlToLatex, ommlToMathML } from '../src/index'
import { latexToMathML, latexToOmml } from '../src/parse'

const omml = (latex: string) => latexToOmml(latex)

function errorOf(latex: string): LatexError {
  try {
    latexToOmml(latex)
  } catch (e) {
    if (e instanceof LatexError) return e
    throw e
  }
  throw new Error(`no error for ${latex}`)
}

describe('latexToOmml', () => {
  it('a big operator takes its operand up to the next relation', () => {
    const xml = omml(String.raw`\sum_{i=1}^{n} a_i b_i = c`)
    expect(xml).toMatch(
      /<m:nary>.*<m:e><m:sSub>.*<\/m:sSub><m:sSub>.*<\/m:sSub><\/m:e><\/m:nary><m:r><m:t xml:space="preserve">=c</,
    )
    // brackets keep a + inside the operand
    expect(omml(String.raw`\int (x + 1) dx`)).toMatch(
      /<m:e><m:r><m:t xml:space="preserve">\(x\+1\)dx<\/m:t><\/m:r><\/m:e>/,
    )
  })

  it('a function takes its argument and its brackets', () => {
    expect(omml(String.raw`\sin x + 1`)).toBe(
      '<m:func><m:fName><m:r><m:rPr><m:sty m:val="p"/></m:rPr><m:t xml:space="preserve">sin</m:t></m:r></m:fName>' +
        '<m:e><m:r><m:t xml:space="preserve">x</m:t></m:r></m:e></m:func><m:r><m:t xml:space="preserve">+1</m:t></m:r>',
    )
    expect(omml(String.raw`\log(1+x)`)).toContain(
      '<m:e><m:r><m:t xml:space="preserve">(1+x)</m:t></m:r></m:e>',
    )
    expect(omml(String.raw`\lim_{x \to 0} f`)).toContain('<m:fName><m:limLow><m:e>')
    // a name with nothing after it is just the name
    expect(omml(String.raw`\max = 3`)).not.toContain('<m:func>')
  })

  it('fonts are OMML script and style on plain letters', () => {
    expect(omml(String.raw`\mathbb{R}`)).toBe(
      '<m:r><m:rPr><m:scr m:val="double-struck"/><m:sty m:val="p"/></m:rPr><m:t xml:space="preserve">R</m:t></m:r>',
    )
    expect(omml(String.raw`\mathbf{v}`)).toContain('<m:sty m:val="b"/>')
    expect(omml(String.raw`\text{if }x`)).toContain(
      '<m:rPr><m:nor/></m:rPr><m:t xml:space="preserve">if </m:t>',
    )
    // a font marks only what it changes: the digit in \mathrm{H_2O} stays plain
    expect(omml(String.raw`\mathrm{H_2O}`)).toContain(
      '<m:sub><m:r><m:t xml:space="preserve">2</m:t></m:r></m:sub>',
    )
  })

  it('a literal \\& is no alignment mark', () => {
    const latex = String.raw`\begin{aligned} a \& b &= c \\ d &= e \end{aligned}`
    const xml = omml(latex)
    expect(xml).toContain('<m:r><m:rPr><m:lit/></m:rPr><m:t xml:space="preserve">&amp;</m:t></m:r>')
    // it reads back as \& and draws as a character in the first column
    expect(ommlToLatex(`<m:oMath>${xml}</m:oMath>`)).toBe(
      String.raw`\begin{aligned}a\&b & = c \\ d & = e\end{aligned}`,
    )
    const mathml = ommlToMathML(`<m:oMath>${xml}</m:oMath>`)
    expect(mathml).toContain('<mo>&amp;</mo>')
    expect(mathml.match(/<mtd/g)).toHaveLength(4)
    // outside an array the same \& reads back escaped too
    expect(ommlToLatex(`<m:oMath>${omml(String.raw`a \& b`)}</m:oMath>`)).toBe(String.raw`a\&b`)
  })

  it('aligned text keeps its ampersand in one cell', () => {
    const xml = omml(String.raw`\begin{aligned}\text{R\&D}&=x\\y&=2\end{aligned}`)
    const mathml = ommlToMathML(xml)
    expect(mathml).toContain('<mtext>R&amp;D</mtext>')
    expect(mathml.match(/<mtd/g)).toHaveLength(4)
    expect(omml(ommlToLatex(xml)!)).toBe(xml)
  })

  it('aligned rows keep their & marks in an equation array', () => {
    const xml = omml(String.raw`\begin{aligned} a &= b \\ &= c \end{aligned}`)
    expect(xml).toBe(
      '<m:eqArr><m:e><m:r><m:t xml:space="preserve">a&amp;=b</m:t></m:r></m:e>' +
        '<m:e><m:r><m:t xml:space="preserve">&amp;=c</m:t></m:r></m:e></m:eqArr>',
    )
    expect(omml(String.raw`a \\ b`)).toMatch(/^<m:eqArr>/)
  })

  it('matrix rows all have the same number of cells', () => {
    const xml = omml(String.raw`\begin{pmatrix} 1 & 2 \\ 3 \end{pmatrix}`)
    expect(xml).toContain('<m:count m:val="2"/>')
    expect(xml.match(/<m:mr>/g)).toHaveLength(2)
    expect(xml.match(/<m:e>/g)!.length).toBe(5) // the delimiter's m:e and four cells
  })

  it('pasted math delimiters are taken off', () => {
    for (const wrapped of ['$x^2$', '$$x^2$$', '\\(x^2\\)', '\\[x^2\\]'])
      expect(omml(wrapped)).toBe(omml('x^2'))
  })

  it('two pasted formulas are an error, not one formula', () => {
    expect(errorOf('$a$ and $b$')).toMatchObject({
      code: 'unexpected-character',
      pos: 2,
      detail: '$',
    })
    expect(errorOf('a $ b')).toMatchObject({ code: 'unexpected-character', pos: 2 })
    // an escaped dollar and dollars inside \text stay what they were
    expect(omml(String.raw`\$5`)).toContain('$5')
    expect(omml(String.raw`\text{costs $x$}`)).toContain('costs ')
  })

  it('an error says what is wrong and where', () => {
    const unknown = errorOf(String.raw`a + \foo{b}`)
    expect(unknown).toMatchObject({ code: 'unknown-command', pos: 4, detail: '\\foo' })
    expect(unknown.message).toBe('Unsupported command: \\foo (at character 5)')
    expect(errorOf('{x + y')).toMatchObject({ code: 'missing-close-brace', pos: 0 })
    expect(errorOf('x}')).toMatchObject({ code: 'unexpected-close-brace', pos: 1 })
    expect(errorOf(String.raw`\left( x`)).toMatchObject({ code: 'missing-right', pos: 0 })
    expect(errorOf(String.raw`x \right)`)).toMatchObject({ code: 'unexpected-right', pos: 2 })
    expect(errorOf(String.raw`\begin{foo} x \end{foo}`)).toMatchObject({
      code: 'unknown-environment',
      detail: 'foo',
    })
    expect(errorOf(String.raw`\begin{matrix} x`)).toMatchObject({
      code: 'missing-end',
      detail: 'matrix',
    })
    expect(errorOf(String.raw`\frac{1}`)).toMatchObject({
      code: 'missing-argument',
      detail: '\\frac',
    })
    expect(errorOf(String.raw`\left\foo x \right)`)).toMatchObject({
      code: 'bad-delimiter',
      pos: 5,
    })
    // offsets stay in the caller's text when delimiters are taken off
    expect(errorOf(String.raw`$\foo$`)).toMatchObject({ code: 'unknown-command', pos: 1 })
  })

  it('characters XML does not allow are refused, and stripped from \\text', () => {
    // "\frac" and "\beta" in a JSON string with one backslash decode to U+000C and U+0008
    expect(errorOf('a\fb')).toMatchObject({ code: 'unexpected-character', pos: 1 })
    expect(errorOf('\beta')).toMatchObject({ code: 'unexpected-character', pos: 0 })
    expect(errorOf('x\uFFFE')).toMatchObject({ code: 'unexpected-character', pos: 1 })
    const xml = omml('\\text{a\u0001b}')
    expect(xml).toContain('ab')
    expect(xml).not.toContain('\u0001')
    // tabs and line breaks are still white space
    expect(omml('a\t+\nb')).toBe(omml('a + b'))
  })

  it("KaTeX's blackboard shortcuts \\R, \\N and \\Z are double-struck letters", () => {
    expect(omml(String.raw`x \in \R`)).toBe(omml(String.raw`x \in \mathbb{R}`))
    expect(omml(String.raw`\N \subset \Z`)).toBe(omml(String.raw`\mathbb{N} \subset \mathbb{Z}`))
  })

  it('cancel directions and one-way phantoms reach the OMML', () => {
    expect(omml(String.raw`\cancel{x}`)).toContain('<m:strikeBLTR m:val="1"/>')
    expect(omml(String.raw`\bcancel{x}`)).toContain('<m:strikeTLBR m:val="1"/>')
    expect(omml(String.raw`\bcancel{x}`)).not.toContain('strikeBLTR')
    const both = omml(String.raw`\xcancel{x}`)
    expect(both).toContain('<m:strikeBLTR m:val="1"/>')
    expect(both).toContain('<m:strikeTLBR m:val="1"/>')
    expect(omml(String.raw`\phantom{x}`)).toContain('<m:phantPr><m:show m:val="0"/></m:phantPr>')
    expect(omml(String.raw`\hphantom{x}`)).toContain(
      '<m:phantPr><m:show m:val="0"/><m:zeroAsc m:val="1"/><m:zeroDesc m:val="1"/></m:phantPr>',
    )
    expect(omml(String.raw`\vphantom{x}`)).toContain(
      '<m:phantPr><m:show m:val="0"/><m:zeroWid m:val="1"/></m:phantPr>',
    )
  })

  it('latexToMathML gives the MathML or the error', () => {
    expect(latexToMathML('  ')).toBeNull()
    expect(latexToMathML('x^2')).toEqual({ mathml: expect.stringContaining('<msup>') })
    const bad = latexToMathML(String.raw`\foo`)
    expect(bad && 'error' in bad && bad.error).toBeInstanceOf(LatexError)
  })
})
