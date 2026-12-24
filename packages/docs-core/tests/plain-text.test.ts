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

  it('plain text writes the text of a text box, shape, caption or form line, and the notes', () => {
    const kept = (previewText: string, attrs = {}) => ({
      type: 'docProtected',
      attrs: { blockType: 'passthrough', previewText, ...attrs },
    })
    const mark = (kind: string, id: string, num: number, marks: object[] = []) => ({
      type: 'docNoteRef',
      attrs: { kind, id, num },
      marks,
    })
    const line = (...content: object[]) => ({ type: 'docParagraph', content })
    const doc = {
      type: 'doc',
      content: [
        kept('The review\u00a0covers  a year.\nNew!\n\nBox'),
        kept('Figure 1. The site'),
        kept('A photo', { blockType: 'image' }),
        kept('GONE', { blockRevision: { kind: 'del' } }),
        line({ type: 'text', text: 'Costs' }, mark('endnote', '4', 1), mark('footnote', '7', 2), {
          type: 'docRuby',
          attrs: { base: '漢字', text: 'かんじ' },
        }),
        line({ type: 'text', text: 'Old' }, mark('footnote', '6', 1, [{ type: 'del' }])),
        { type: 'docTable', attrs: { blockRevision: { kind: 'del' } }, content: [] },
      ],
    }
    const notes = {
      // the mark of note 9 stands in a paragraph kept as it is
      footnote: [
        { id: '9', text: 'In a box' },
        { id: '6', text: 'Deleted' },
        { id: '7', text: 'Two\nlines' },
      ],
      endnote: [{ id: '4', text: 'End' }],
    }
    expect(documentPlainText(doc, notes).text).toBe(
      'The review\u00a0covers a year.\nNew!\nBox\nFigure 1. The site\n\nCosts[i][2]漢字\nOld\n' +
        '\n[2] Two\nlines\nIn a box\n[i] End\n',
    )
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
