// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * The commands behind the newly bound Word chords —
 * Shift+F3 case ring, Ctrl+T hanging indent, Ctrl+Q paragraph reset,
 * Alt+Shift+Up/Down paragraph moves, and the editor-keymap inserts.
 */
import { describe, expect, it } from 'vitest'
import { flushSync } from 'svelte'
import { strFromU8, unzipSync } from 'fflate'
import { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { TextSelection } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { applyCase, nextCaseMode, selectionText } from '@gladoffice/docs-core/editor/case-transform'
import { stepHangingIndent, stepParagraphIndent } from '@gladoffice/docs-core/editor/indent'
import { moveBlocks } from '@gladoffice/docs-core/editor/move-block'
import { clearParagraphFormatting } from '../src/renderer/paragraph-actions'
import { nativeRetirementDocs } from './helpers/native-retirement-docs'

function makeEditor(texts: string[] = ['first block', 'second block']): Editor {
  return new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: texts.map((text) => ({
        type: 'docParagraph',
        content: [{ type: 'text', text }],
      })),
    },
  })
}

const selectAll = (editor: Editor, from: number, to: number) =>
  editor.view.dispatch(
    editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, to)),
  )

const press = (editor: Editor, init: KeyboardEventInit): boolean => {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  editor.view.dom.dispatchEvent(event)
  return event.defaultPrevented
}

describe('Shift+F3 case ring', () => {
  it('walks lowercase → UPPERCASE → Capitalize Each Word', () => {
    expect(nextCaseMode('hello world')).toBe('upper')
    expect(nextCaseMode('HELLO WORLD')).toBe('title')
    expect(nextCaseMode('Hello World')).toBe('lower')
    // digits and punctuation alone never move the ring off its entry point
    expect(nextCaseMode('123')).toBe('lower')
  })

  it('rewrites the selection and keeps its marks', () => {
    const editor = makeEditor(['hello world'])
    selectAll(editor, 1, 12)
    applyCase(editor, nextCaseMode(selectionText(editor)))
    expect(editor.state.doc.textContent).toBe('HELLO WORLD')
    applyCase(editor, nextCaseMode(selectionText(editor)))
    expect(editor.state.doc.textContent).toBe('Hello World')
    editor.destroy()
  })

  it('rewrites every run when the selection spans several', () => {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: {
        type: 'doc',
        content: [
          {
            type: 'docParagraph',
            content: [
              { type: 'text', text: 'hello ' },
              { type: 'text', marks: [{ type: 'bold' }], text: 'world' },
            ],
          },
        ],
      },
    })
    selectAll(editor, 1, 12)
    applyCase(editor, 'upper')
    expect(editor.state.doc.textContent).toBe('HELLO WORLD')
    // the selection has to survive intact, or the next press only re-cases the tail
    expect([editor.state.selection.from, editor.state.selection.to]).toEqual([1, 12])
    applyCase(editor, nextCaseMode(selectionText(editor)))
    expect(editor.state.doc.textContent).toBe('Hello World')
    editor.destroy()
  })

  it('keeps the whole phrase selected when uppercasing lengthens it', () => {
    // ß uppercases to SS, so the rewritten run is longer than the original
    const editor = makeEditor(['straße hell'])
    selectAll(editor, 1, 12)
    applyCase(editor, 'upper')
    expect(editor.state.doc.textContent).toBe('STRASSE HELL')
    expect(selectionText(editor)).toBe('STRASSE HELL')
    applyCase(editor, nextCaseMode(selectionText(editor)))
    expect(editor.state.doc.textContent).toBe('Strasse Hell')
    editor.destroy()
  })

  it('changes every cell of a selected table column, and keeps the cells selected', () => {
    const cell = (text: string) => ({
      type: 'docTableCell',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text }] }],
    })
    const editor = makeEditor()
    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'docTable',
          content: [
            ['straße', 'one'],
            ['hello', 'two'],
            ['world', 'three'],
          ].map((row) => ({ type: 'docTableRow', content: row.map(cell) })),
        },
      ],
    })
    const cells: number[] = []
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'docTableCell') cells.push(pos)
    })
    editor.view.dispatch(
      editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cells[0]!, cells[4]!)),
    )
    const texts = () => {
      const out: string[] = []
      editor.state.doc.descendants((node) => {
        if (node.type.name === 'docTableCell') out.push(node.textContent)
      })
      return out
    }
    applyCase(editor, nextCaseMode(selectionText(editor)))
    expect(texts()).toEqual(['STRASSE', 'one', 'HELLO', 'two', 'WORLD', 'three'])
    expect(editor.state.selection).toBeInstanceOf(CellSelection)
    applyCase(editor, nextCaseMode(selectionText(editor)))
    expect(texts()).toEqual(['Strasse', 'one', 'Hello', 'two', 'World', 'three'])
    editor.destroy()
  })

  it('leaves a collapsed caret alone', () => {
    const editor = makeEditor(['hello world'])
    selectAll(editor, 3, 3)
    expect(applyCase(editor, 'upper')).toBe(false)
    expect(editor.state.doc.textContent).toBe('hello world')
    editor.destroy()
  })
})

describe('hanging indent operations', () => {
  it('indents the block and pulls the first line back', () => {
    const editor = makeEditor(['paragraph'])
    selectAll(editor, 3, 3)
    stepHangingIndent(editor, 1)
    expect(editor.state.doc.child(0).attrs.indentLeft).toBe(720)
    expect(editor.state.doc.child(0).attrs.indentFirstLine).toBe(-720)
    editor.destroy()
  })

  it('reverses back to no indent', () => {
    const editor = makeEditor(['paragraph'])
    selectAll(editor, 3, 3)
    stepHangingIndent(editor, 1)
    stepHangingIndent(editor, 1)
    expect(editor.state.doc.child(0).attrs.indentLeft).toBe(1440)
    stepHangingIndent(editor, -1)
    stepHangingIndent(editor, -1)
    expect(editor.state.doc.child(0).attrs.indentLeft).toBeNull()
    expect(editor.state.doc.child(0).attrs.indentFirstLine).toBeNull()
    editor.destroy()
  })
})

describe('clear paragraph formatting (Ctrl+Q)', () => {
  it('drops direct paragraph attrs but keeps the text', () => {
    const editor = makeEditor(['paragraph'])
    selectAll(editor, 3, 3)
    stepParagraphIndent(editor, 1)
    editor.commands.updateAttributes('docParagraph', { align: 'center', lineSpacing: 2 })
    clearParagraphFormatting(editor)
    const block = editor.state.doc.child(0)
    expect(block.attrs.align).toBeNull()
    expect(block.attrs.lineSpacing).toBeNull()
    expect(block.attrs.indentLeft).toBeNull()
    expect(editor.state.doc.textContent).toBe('paragraph')
    editor.destroy()
  })
})

describe('move paragraph (⌥⇧↑ / ⌥⇧↓)', () => {
  it('swaps the block with its neighbor', () => {
    const editor = makeEditor(['one', 'two', 'three'])
    selectAll(editor, 7, 7) // inside "two"
    expect(moveBlocks(editor, -1)).toBe(true)
    expect(editor.state.doc.child(0).textContent).toBe('two')
    expect(editor.state.doc.child(1).textContent).toBe('one')
    expect(moveBlocks(editor, 1)).toBe(true)
    expect(editor.state.doc.child(1).textContent).toBe('two')
    editor.destroy()
  })

  it('declines at the document edges', () => {
    const editor = makeEditor(['one', 'two'])
    selectAll(editor, 2, 2)
    expect(moveBlocks(editor, -1)).toBe(false)
    expect(editor.state.doc.child(0).textContent).toBe('one')
    editor.destroy()
  })

  it('carries a multi-block selection', () => {
    const editor = makeEditor(['one', 'two', 'three'])
    selectAll(editor, 2, 7) // "one" through "two"
    expect(moveBlocks(editor, 1)).toBe(true)
    expect(editor.state.doc.child(0).textContent).toBe('three')
    expect(editor.state.doc.child(1).textContent).toBe('one')
    expect(editor.state.doc.child(2).textContent).toBe('two')
    editor.destroy()
  })
})

describe('editor keymap inserts', () => {
  it('Mod-Shift-Enter inserts a column break', () => {
    const editor = makeEditor(['paragraph'])
    selectAll(editor, 5, 5)
    expect(press(editor, { key: 'Enter', code: 'Enter', ctrlKey: true, shiftKey: true })).toBe(true)
    let colBreaks = 0
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'hardBreak' && node.attrs.colBreak === true) colBreaks++
    })
    expect(colBreaks).toBe(1)
    editor.destroy()
  })

  it('Mod-Shift-Space and Mod-Shift-Hyphen insert the non-breaking characters', () => {
    const editor = makeEditor(['ab'])
    selectAll(editor, 2, 2)
    expect(press(editor, { key: ' ', code: 'Space', ctrlKey: true, shiftKey: true })).toBe(true)
    expect(press(editor, { key: '-', code: 'Minus', ctrlKey: true, shiftKey: true })).toBe(true)
    expect(editor.state.doc.textContent).toBe('a\u00a0\u2011b')
    editor.destroy()
  })

  it('Alt-Shift-ArrowUp moves the block', () => {
    const editor = makeEditor(['one', 'two'])
    selectAll(editor, 7, 7)
    expect(press(editor, { key: 'ArrowUp', code: 'ArrowUp', altKey: true, shiftKey: true })).toBe(
      true,
    )
    expect(editor.state.doc.child(0).textContent).toBe('two')
    editor.destroy()
  })
})

describe('editor keymap inserts in the Docs root, saved and undone', () => {
  type View = Awaited<ReturnType<typeof nativeRetirementDocs>>
  /** the real root with "ab" outside the undo history and the caret between a and b */
  async function typed() {
    const view = await nativeRetirementDocs()
    const editor = view.controller.editor
    const paragraph = editor.schema.nodeFromJSON({
      type: 'docParagraph',
      content: [{ type: 'text', text: 'ab' }],
    })
    editor.view.dispatch(
      editor.state.tr
        .replaceWith(0, editor.state.doc.content.size, paragraph)
        .setMeta('addToHistory', false),
    )
    editor.commands.setTextSelection(2)
    flushSync()
    return view
  }
  const documentXml = async (view: View) =>
    strFromU8(unzipSync((await view.controller.serializeDocument()).bytes)['word/document.xml']!)

  it('Ctrl+Shift+Enter saves a column break and one undo removes it', async () => {
    const view = await typed()
    const editor = view.controller.editor
    expect(view.key('Enter', 'Enter', { ctrlKey: true, shiftKey: true }).defaultPrevented).toBe(
      true,
    )
    const breaks: unknown[] = []
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'hardBreak') breaks.push(node.attrs.colBreak)
    })
    expect(breaks).toEqual([true])
    const xml = await documentXml(view)
    expect(xml).toMatch(/<w:t[^>]*>a<\/w:t>(?:(?!<w:t[ >])[\s\S])*<w:br w:type="column"\/>/)
    editor.commands.undo()
    flushSync()
    let left = 0
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'hardBreak') left++
    })
    expect(left).toBe(0)
    expect(editor.state.doc.textContent).toBe('ab')
    expect(await documentXml(view)).not.toContain('w:type="column"')
  })

  it('Ctrl+Shift+Space and Ctrl+Shift+Hyphen save a no-break space and w:noBreakHyphen, each undone', async () => {
    const view = await typed()
    const editor = view.controller.editor
    expect(view.key('Space', ' ', { ctrlKey: true, shiftKey: true }).defaultPrevented).toBe(true)
    // the two presses are separate undo steps
    editor.view.dispatch(closeHistory(editor.state.tr))
    expect(view.key('Minus', '-', { ctrlKey: true, shiftKey: true }).defaultPrevented).toBe(true)
    expect(editor.state.doc.textContent).toBe('a\u00a0\u2011b')
    const xml = await documentXml(view)
    expect(xml).toContain('a\u00a0')
    expect(xml).toContain('<w:noBreakHyphen/>')
    expect(xml).not.toContain('\u2011')
    editor.commands.undo()
    flushSync()
    expect(editor.state.doc.textContent).toBe('a\u00a0b')
    expect(await documentXml(view)).not.toContain('<w:noBreakHyphen/>')
    editor.commands.undo()
    flushSync()
    expect(editor.state.doc.textContent).toBe('ab')
    expect(await documentXml(view)).not.toContain('\u00a0')
  })
})
