// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { Editor, type JSONContent } from '@tiptap/core'
import type { StyleInfo } from '@gladoffice/docx-engine'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import {
  applyPainterFormat,
  pickUpPainterFormat,
  painterWordRangeAt,
} from '@gladoffice/docs-core/editor/format-painter'

vi.mock('react', () => {
  throw new Error('Format Painter operations must not load React')
})
const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
})
const text = (value: string, marks: JSONContent['marks'] = []): JSONContent => ({
  type: 'text',
  text: value,
  marks,
})
const paragraph = (content: JSONContent[], attrs = {}): JSONContent => ({
  type: 'docParagraph',
  attrs,
  content,
})
function setup(content: JSONContent[]) {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: { type: 'doc', content },
    editorProps: { handleScrollToSelection: () => true },
  })
  editors.push(editor)
  return editor
}
const style = (
  styleId: string,
  type: StyleInfo['type'],
  display: StyleInfo['display'],
): StyleInfo => ({
  styleId,
  name: styleId,
  type,
  display,
})

it('Docs Format Painter picks the first selected text run without semantic or raw XML marks', () => {
  const editor = setup([
    paragraph([
      text('first', [
        { type: 'bold' },
        { type: 'link', attrs: { href: '#source' } },
        { type: 'comment', attrs: { ids: 'source-comment' } },
        { type: 'ins', attrs: { id: 'source-insertion', author: 'Source' } },
        { type: 'docTextStyle', attrs: { fontAscii: 'Georgia', rawRPr: '<w:rPr/>' } },
      ]),
      text(' last'),
    ]),
  ])
  editor.commands.setTextSelection({ from: 1, to: 11 })
  const before = editor.getJSON()
  const picked = pickUpPainterFormat(editor)!
  expect(picked.marks.map((mark) => mark.type)).toEqual(['bold', 'docTextStyle'])
  expect(picked.marks[1]!.attrs.fontAscii).toBe('Georgia')
  expect(picked.marks[1]!.attrs).not.toHaveProperty('rawRPr')
  expect(editor.getJSON()).toEqual(before)
})

it('Docs Format Painter resolves inherited character formatting without copying fallback fonts', () => {
  const editor = setup([
    paragraph(
      [
        text('source text', [
          {
            type: 'docTextStyle',
            attrs: {
              styleId: 'Character',
              sizeHalfPoints: 32,
              fontAscii: 'Direct Latin',
              rawRPr: '<w:rPr/>',
            },
          },
        ]),
      ],
      { styleId: 'Body', lineSpacing: 2, indentLeft: 240 },
    ),
  ])
  const styles = new Map([
    [
      'Character',
      style('Character', 'character', {
        italic: true,
        sizeHalfPoints: 30,
        fontAscii: 'Character Latin',
        color: '224466',
        font: 'Fallback Face',
        eaSlotEmpty: true,
        csFont: 'Complex Face',
      }),
    ],
    [
      'Body',
      style('Body', 'paragraph', {
        bold: true,
        sizeHalfPoints: 24,
        fontAscii: 'Paragraph Latin',
        color: '668899',
        font: 'Declared East Asian',
        charSpacingTwips: 12,
      }),
    ],
  ])
  editor.commands.setTextSelection({ from: 1, to: 4 })
  const picked = pickUpPainterFormat(editor, {
    styles,
    docDefaults: {
      sizeHalfPoints: 20,
      asciiFont: 'Default Latin',
      color: '112233',
    },
  })!
  expect(picked.block).toBeNull()
  expect(picked.marks.map((mark) => mark.type)).toEqual(['bold', 'italic', 'docTextStyle'])
  expect(picked.marks[2]!.attrs).toMatchObject({
    sizeHalfPoints: 32,
    fontAscii: 'Direct Latin',
    color: '224466',
    font: 'Declared East Asian',
    csFont: 'Complex Face',
    charSpacingTwips: 12,
  })
  expect(picked.marks[2]!.attrs).not.toHaveProperty('rawRPr')
})

it('Docs Format Painter resolves document defaults for a partial plain-text selection', () => {
  const editor = setup([paragraph([text('plain source')])])
  editor.commands.setTextSelection({ from: 1, to: 4 })
  const picked = pickUpPainterFormat(editor, {
    docDefaults: {
      bold: true,
      sizeHalfPoints: 22,
      asciiFont: 'Calibri',
      color: '123456',
      eastAsiaFont: 'Fallback Face',
      eaSlotEmpty: true,
    },
  })!
  expect(picked.block).toBeNull()
  expect(picked.marks[0]!.type).toBe('bold')
  expect(picked.marks[1]!.attrs).toMatchObject({
    sizeHalfPoints: 22,
    fontAscii: 'Calibri',
    color: '123456',
  })
  expect(picked.marks[1]!.attrs.font ?? null).toBeNull()
})

it.each(['caret', 'paragraph', 'cross-paragraph'] as const)(
  'Docs Format Painter carries paragraph formatting for a %s pickup',
  (selection) => {
    const editor = setup([
      paragraph([text('first')], {
        styleId: 'Body',
        lineSpacing: 2,
        indentLeft: 240,
        bookmarks: ['source-bookmark'],
      }),
      paragraph([text('second')]),
    ])
    editor.commands.setTextSelection(
      selection === 'caret'
        ? 2
        : {
            from: 1,
            to: selection === 'paragraph' ? 6 : 10,
          },
    )
    const picked = pickUpPainterFormat(editor, {
      styles: new Map([['Body', style('Body', 'paragraph', { sizeHalfPoints: 36 })]]),
    })!
    expect(picked.block).toMatchObject({
      type: 'docParagraph',
      attrs: { styleId: 'Body', lineSpacing: 2, indentLeft: 240 },
    })
    expect(picked.block!.attrs).not.toHaveProperty('bookmarks')
    expect(picked.marks).toEqual([])
  },
)

it('Docs Format Painter preserves target identity and independent undo steps', () => {
  const editor = setup([
    {
      type: 'docHeading',
      attrs: {
        level: 2,
        styleId: 'Heading2',
        lineSpacing: 2,
        indentLeft: 240,
        docxIndex: 1,
        bookmarks: ['source-bookmark'],
      },
      content: [text('source', [{ type: 'bold' }])],
    },
    paragraph(
      [
        text('target', [
          { type: 'italic' },
          { type: 'link', attrs: { href: '#target' } },
          { type: 'comment', attrs: { ids: 'target-comment' } },
          { type: 'ins', attrs: { id: 'target-insertion', author: 'Target' } },
        ]),
      ],
      {
        docxIndex: 9,
        bookmarks: ['target-bookmark'],
        commentStarts: ['target-comment'],
        commentEnds: ['target-comment'],
        sdtShell: '<w:sdtPr/>',
        indentRight: 720,
        shadingFill: 'FFEEDD',
      },
    ),
    paragraph([text('another')]),
  ])
  editor.commands.setTextSelection({ from: 1, to: 7 })
  const before = editor.getJSON()
  const picked = pickUpPainterFormat(editor)!
  applyPainterFormat(editor, picked, 9, 15, 9)
  const target = editor.state.doc.child(1)
  expect(target.type.name).toBe('docHeading')
  expect(target.attrs).toMatchObject({
    level: 2,
    styleId: 'Heading2',
    lineSpacing: 2,
    indentLeft: 240,
    indentRight: null,
    shadingFill: null,
    docxIndex: 9,
    bookmarks: ['target-bookmark'],
    commentStarts: ['target-comment'],
    commentEnds: ['target-comment'],
    sdtShell: '<w:sdtPr/>',
  })
  expect(target.firstChild!.marks.map((mark) => mark.type.name)).toEqual([
    'bold',
    'link',
    'comment',
    'ins',
  ])
  expect(target.firstChild!.marks.find((mark) => mark.type.name === 'link')!.attrs.href).toBe(
    '#target',
  )
  expect(target.firstChild!.marks.find((mark) => mark.type.name === 'ins')!.attrs.id).toBe(
    'target-insertion',
  )
  expect(editor.state.selection.from).toBe(9)
  const oneStroke = editor.getJSON()
  applyPainterFormat(editor, picked, 17, 24, 17)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.getJSON()).toEqual(oneStroke)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.getJSON()).toEqual(before)
})

it('Docs Format Painter targets the clicked word including trailing spaces', () => {
  const editor = setup([paragraph([text('alpha  beta')]), paragraph([text('   ')])])
  expect(painterWordRangeAt(editor.state.doc.resolve(3))).toEqual({ from: 1, to: 8 })
  expect(painterWordRangeAt(editor.state.doc.resolve(15))).toEqual({ from: 15, to: 15 })
  expect(painterWordRangeAt(editor.state.doc.resolve(0))).toBeNull()
})

it.each(['read-only', 'destroyed'])('Docs Format Painter does not pick up a %s editor', (state) => {
  const editor = setup([paragraph([text('source')])])
  if (state === 'destroyed') editor.destroy()
  else editor.setEditable(false)
  expect(pickUpPainterFormat(editor)).toBeNull()
})
