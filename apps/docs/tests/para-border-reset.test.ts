// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { mergePPrFormat } from '@gladoffice/docx-engine'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { paraBorderPadding } from '@gladoffice/docs-core/editor/hf-dom'

function paraStyle(attrs: Record<string, unknown>): CSSStyleDeclaration {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        {
          type: 'docParagraph',
          attrs: { docxIndex: null, ...attrs },
          content: [{ type: 'text', text: 'x' }],
        },
      ],
    },
  })
  const style = editor.view.dom.querySelector('p')!.style
  editor.destroy()
  return style
}

function listItemStyle(attrs: Record<string, unknown>): CSSStyleDeclaration {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        {
          type: 'docListItem',
          attrs: { docxIndex: null, kind: 'bullet', ilvl: 0, ...attrs },
          content: [{ type: 'text', text: 'x' }],
        },
      ],
    },
  })
  const style = editor.view.dom.querySelector<HTMLElement>('.doc-li')!.style
  editor.destroy()
  return style
}

describe('drawn borders on a list item', () => {
  it('keep the list indent: no inline padding-left/right', () => {
    const style = listItemStyle({ borders: 'tblr', indentLeft: 300, indentFirstLine: -360 })
    expect(style.borderLeftStyle).toBe('solid')
    expect(style.paddingLeft).toBe('')
    expect(style.paddingRight).toBe('')
    expect(style.getPropertyValue('--li-left')).toBe('15pt')
  })
})

describe('the box of a paragraph', () => {
  const room = (style: CSSStyleDeclaration, ...names: string[]) =>
    names.map((name) => style.getPropertyValue(`--doc-${name}`))

  it('stands outside the indents, with a hanging first line inside', () => {
    const borderLines = JSON.stringify({ l: { spacePt: 4, szPt: 0.5 }, r: { szPt: 3 } })
    const hang = { indentLeft: 720, indentFirstLine: -360 }
    const style = paraStyle({ borders: 'lr', borderLines, ...hang })
    expect(room(style, 'ind-start', 'hang', 'gap-start', 'line-start')).toEqual([
      '36pt',
      '18pt',
      '5.4pt',
      '1px',
    ])
    expect(room(style, 'gap-end', 'line-end')).toEqual(['1.4pt', '4px'])
    expect(style.getPropertyValue('margin-inline')).toContain('var(--doc-hang')
    const filled = paraStyle({ shadingFill: 'FFFF00', ...hang })
    expect(filled.getPropertyValue('margin-inline')).toContain('var(--doc-hang')
    // right to left, the line at the right edge is the one before the text
    const rtl = paraStyle({ borders: 'r', borderLines, bidi: true })
    expect(room(rtl, 'line-start', 'line-end')).toEqual(['4px', ''])
  })

  it('leaves plain and listed paragraphs as they are', () => {
    const plain = paraStyle({ indentLeft: 720 })
    expect(plain.getPropertyValue('margin-inline-start')).toBe('36pt')
    expect(room(listItemStyle({ borders: 'l' }), 'line-start')).toEqual([''])
  })

  it('is as much wider than its frame, whose width is that of the text', () => {
    const frame = JSON.stringify({ wTwips: 3000, xTwips: 400, yTwips: 0, hAnchor: 'text' })
    const style = paraStyle({ borders: 'lr', frame })
    expect(style.width).toMatch(/^calc\(150\.00pt \+ var\(--doc-gap-start/)
    expect(style.marginLeft).toMatch(/^calc\(20\.00pt - var\(--doc-gap-start/)
    expect(paraStyle({ borders: 'tb', frame }).width).toBe('150pt')
  })

  it('a side reset to none gives up the room its style kept for it', () => {
    const style = paraStyle({ borderReset: 'l' })
    expect(room(style, 'line-start', 'gap-start')).toEqual(['0px', '0pt'])
  })
})

describe('direct w:pBdr none over a style border', () => {
  it('emits an inline border-none for the reset sides only', () => {
    const style = paraStyle({ styleId: 'HDR', borderReset: 'b' })
    expect(style.borderBottomStyle).toBe('none')
    expect(style.borderTopStyle).toBe('')
    expect(style.paddingBottom).toBe('0px')
    expect(style.paddingTop).toBe('')
  })

  it('keeps drawn sides next to reset ones', () => {
    const style = paraStyle({ borders: 't', borderReset: 'b' })
    expect(style.borderTopStyle).toBe('solid')
    expect(style.borderTopWidth).toBe('1px')
    expect(style.borderBottomStyle).toBe('none')
    expect(style.paddingTop).toBe('0px')
    // the reset side also drops the style-level w:space gap
    expect(style.paddingBottom).toBe('0px')
    expect(style.paddingLeft).toBe('')
  })

  it('a reset left/right side drops the style inset on a paragraph', () => {
    const style = paraStyle({ borderReset: 'lr' })
    expect(style.borderLeftStyle).toBe('none')
    expect(style.paddingLeft).toBe('0px')
    expect(style.paddingRight).toBe('0px')
  })

  it('a list item keeps its indent padding when a left/right side is reset', () => {
    const style = listItemStyle({ borderReset: 'lr' })
    expect(style.borderLeftStyle).toBe('none')
    expect(style.paddingLeft).toBe('')
    expect(style.paddingRight).toBe('')
  })

  it('pads drawn top/bottom sides by their w:space, left/right by the text inset', () => {
    const style = paraStyle({
      borders: 'bl',
      borderLines: JSON.stringify({ b: { color: '4F81BD', szPt: 1, spacePt: 4 } }),
    })
    expect(style.paddingTop).toBe('')
    expect(style.paddingBottom).toBe('4pt')
    expect(style.paddingLeft).toBe('4px')
    expect(style.paddingRight).toBe('')
  })

  it('a side with no declared w:space displays the same gap the save writes', () => {
    const xml = mergePPrFormat('<w:pPr></w:pPr>', { borders: 'tb' })
    const saved = [...xml.matchAll(/w:space="(\d+)"/g)].map((m) => Number(m[1]))
    expect(saved).toEqual([0, 0])
    const padding = paraBorderPadding('tb')
    expect(parseFloat(padding.paddingTop!)).toBe(saved[0])
    expect(parseFloat(padding.paddingBottom!)).toBe(saved[1])
    expect(paraStyle({ borders: 'tb' }).paddingBottom).toBe('0px')
  })
})
