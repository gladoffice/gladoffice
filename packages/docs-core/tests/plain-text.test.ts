// SPDX-License-Identifier: Apache-2.0
// Save As › Plain text (docs/spec/conversions.md, CLI matrix): what it keeps and when it
// warns that formatting was dropped.
import { describe, expect, it } from 'vitest'
import { equationBlockJson, inlineEquationNodeJson, latexParserReady } from '../src/editor/equation'
import { documentPlainText } from '../src/plain-text'

const para = (text: string, attrs: Record<string, unknown> = {}) => ({
  type: 'docParagraph',
  attrs: { docxIndex: 3, styleId: null, align: null, aiChanged: false, ...attrs },
  content: [{ type: 'text', text }],
})

describe('plain text', () => {
  it('plain text of plain paragraphs gives no formatting warning', () => {
    const doc = { type: 'doc', content: [para('One'), para('Two', { styleId: 'Normal' })] }
    expect(documentPlainText(doc)).toEqual({ text: 'One\nTwo\n', formatted: false })
  })

  it('plain text warns when only paragraph alignment or a heading style is lost', () => {
    for (const attrs of [
      { align: 'center' },
      { styleId: 'Heading1' },
      { indentLeft: 20 },
      { lineRule: 'exact', lineRawTwips: 480 },
    ])
      expect(documentPlainText({ type: 'doc', content: [para('One', attrs)] }).formatted).toBe(true)
  })

  it('plain text writes an equation as its LaTeX', async () => {
    await latexParserReady
    const inline = inlineEquationNodeJson('x^2')
    // one from a file has only its OMML
    const fromFile = { ...inline, attrs: { ...inline.attrs, latex: null } }
    const line = (...content: object[]) => ({ type: 'docParagraph', content })
    const cell = { type: 'docTableCell', content: [line(inline)] }
    const doc = {
      type: 'doc',
      content: [
        line({ type: 'text', text: 'So ' }, fromFile),
        line({ ...inline, marks: [{ type: 'del' }] }, { type: 'text', text: 'kept' }),
        equationBlockJson('\\frac{a}{b}'),
        { type: 'docTable', content: [{ type: 'docTableRow', content: [cell, cell] }] },
      ],
    }
    expect(documentPlainText(doc)).toEqual({
      text: 'So $x^2$\nkept\n$$\\frac{a}{b}$$\n$x^2$\t$x^2$\n',
      formatted: true,
    })
  })

  it('plain text keeps display equations apart, two in a paragraph and one beside text', async () => {
    await latexParserReady
    const para = (latex: string) =>
      `<m:oMathPara>${inlineEquationNodeJson(latex).attrs!.omml}</m:oMathPara>`
    const two = {
      type: 'docProtected',
      attrs: { formulaDisplay: { tokens: ['x', '2', 'y=2'], omml: para('x^2') + para('y=2') } },
    }
    const beside = {
      type: 'docParagraph',
      content: [
        { type: 'text', text: 'So' },
        { type: 'hardBreak' },
        { type: 'docInlineMath', attrs: { omml: para('z') } },
      ],
    }
    expect(documentPlainText({ type: 'doc', content: [two, beside] }).text).toBe(
      '$$x^2$$\n$$y = 2$$\nSo\n$$z$$\n',
    )
  })
})
