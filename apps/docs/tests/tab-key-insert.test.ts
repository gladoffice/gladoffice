// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Tab in a body paragraph inserts a tab character (Word tab-stop), instead of
 * leaving the editor to cycle ribbon buttons (issue 101). List indent and
 * table cell motion keep their existing Tab bindings.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { copySheet, createHolder } from '../src/web/pdf-export/sheets'
import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { describe, expect, it, vi } from 'vitest'
import { PHASED_CONTENT_SETTLED_EVENT } from '@gladoffice/docs-core/phased-content'
import { parseDocx, saveDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc, pmDocToSavePlan } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'

const paragraphEditor = (text = 'Hello') =>
  new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text }] }],
    } as never,
  })

/** Drive the real keymap path. `commands.keyboardShortcut` only replays
 *  document steps, so table Tab (a selection-only transaction) would look like a no-op. */
const pressKey = (editor: Editor, key: string, shift = false) => {
  const event = new KeyboardEvent('keydown', {
    key,
    shiftKey: shift,
    bubbles: true,
    cancelable: true,
  })
  editor.view.someProp('handleKeyDown', (fn) => fn(editor.view, event))
}

describe('Tab key inserts a tab stop', () => {
  it('inserts a tab character in a normal paragraph', () => {
    const editor = paragraphEditor()
    editor.commands.setTextSelection(6)
    pressKey(editor, 'Tab')
    expect(editor.state.doc.textContent).toBe('Hello\t')
    editor.destroy()
  })

  it('inserts a tab character in a heading', () => {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: {
        type: 'doc',
        content: [
          {
            type: 'docHeading',
            attrs: { level: 1 },
            content: [{ type: 'text', text: 'Title' }],
          },
        ],
      } as never,
    })
    editor.commands.setTextSelection(6)
    pressKey(editor, 'Tab')
    expect(editor.state.doc.textContent).toBe('Title\t')
    editor.destroy()
  })

  it('Shift-Tab in a paragraph does not cycle away or insert a character', () => {
    const editor = paragraphEditor()
    editor.commands.setTextSelection(6)
    pressKey(editor, 'Tab', true)
    expect(editor.state.doc.textContent).toBe('Hello')
    editor.destroy()
  })

  it('indents a list item from its start and types a tab inside its text', () => {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: {
        type: 'doc',
        content: [
          {
            type: 'docListItem',
            attrs: { kind: 'bullet', numId: '3', ilvl: 0 },
            content: [{ type: 'text', text: 'item' }],
          },
        ],
      } as never,
    })
    editor.commands.setTextSelection(1)
    pressKey(editor, 'Tab')
    expect(editor.state.doc.child(0).attrs.ilvl).toBe(1)
    expect(editor.state.doc.textContent).toBe('item')
    editor.commands.setTextSelection(3)
    pressKey(editor, 'Tab')
    expect(editor.state.doc.child(0).attrs.ilvl).toBe(1)
    expect(editor.state.doc.textContent).toBe('it\tem')
    editor.destroy()
  })

  it('moves to the next table cell, and from the last one into a new row that looks like it', async () => {
    const source = await buildDocx({
      bodyXml:
        '<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/></w:tblPr>' +
        '<w:tblGrid><w:gridCol w:w="4000"/><w:gridCol w:w="4000"/></w:tblGrid>' +
        '<w:tr><w:tc><w:tcPr><w:shd w:val="clear" w:fill="FFCC00"/></w:tcPr><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc>' +
        '<w:tc><w:p><w:r><w:t>B</w:t></w:r></w:p></w:tc></w:tr></w:tbl>',
    })
    const parsed = await parseDocx(source)
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: blocksToPmDoc(parsed.blocks) as never,
    })
    const cells: number[] = []
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'docTableCell') cells.push(pos)
    })
    editor.view.dispatch(
      editor.state.tr.setSelection(TextSelection.create(editor.state.doc, cells[0] + 2)),
    )
    const from = editor.state.selection.from
    pressKey(editor, 'Tab')
    expect(editor.state.selection.from).toBeGreaterThan(from)
    expect(editor.state.doc.textContent).toBe('AB')
    pressKey(editor, 'Tab')
    const table = editor.state.doc.firstChild!
    expect(table.childCount).toBe(2)
    expect(editor.state.selection.$from.node(-1)).toBe(table.child(1).child(0))
    expect(table.child(1).child(0).attrs.fill).toBe('FFCC00')
    editor.destroy()
  })

  it('saves the inserted tab as w:tab', async () => {
    const parsed = await parseDocx(
      await buildDocx({ bodyXml: '<w:p><w:r><w:t>Hi</w:t></w:r></w:p>' }),
    )
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: blocksToPmDoc(parsed.blocks) as never,
    })
    editor.commands.setTextSelection(3)
    pressKey(editor, 'Tab')
    editor.commands.insertContent('there')

    const plan = pmDocToSavePlan(editor.getJSON() as never, parsed.blocks)
    const saved = await saveDocx(parsed, plan.saveBlocks)
    const JSZip = (await import('jszip')).default
    const xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
    expect(xml).toContain('<w:tab/>')
    expect(xml).toContain('Hi')
    expect(xml).toContain('there')
    editor.destroy()
  })
})

it('Docs bar tabs draw full-height rules without advancing text', async () => {
  const parsed = await parseDocx(
    readFileSync(join(__dirname, '../../../fixtures/docs/19-tabs-leaders.docx')),
  )
  const content = blocksToPmDoc(parsed.blocks)
  const bar = content.content!.find((node) => String(node.attrs?.tabStops).includes('"bar"'))!
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: { type: 'doc', content: [bar] } as never,
  })
  const preview = document.body.appendChild(document.createElement('div'))
  const holder = createHolder(preview)
  const oldRects = Object.getOwnPropertyDescriptor(Range.prototype, 'getClientRects')
  try {
    const p = editor.view.dom.querySelector('p')!
    preview.append(editor.view.dom)
    // jsdom supplies no layout: provide only geometry, keeping the tab layout real.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      measureText: () => ({ width: 4 }),
    } as unknown as CanvasRenderingContext2D)
    Object.defineProperty(p, 'offsetWidth', { value: 600 })
    Object.defineProperty(p, 'clientWidth', { value: 600 })
    vi.spyOn(p, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 600, 60))
    vi.spyOn(editor.view, 'coordsAtPos').mockReturnValue({ left: 0, right: 0, top: 0, bottom: 20 })
    Object.defineProperty(Range.prototype, 'getClientRects', {
      configurable: true,
      value: () => [],
    })
    document.dispatchEvent(new Event(PHASED_CONTENT_SETTLED_EVENT))
    expect(p.querySelector<HTMLElement>('.doc-tab')?.style.tabSize).toBe('200px')
    expect(p.textContent).toBe('Leeds\tYorkshire')
    expect(p.style.backgroundImage).toBe('linear-gradient(currentcolor, currentcolor)')
    expect(p.style.backgroundPosition).toBe('140pt 0px')
    expect(p.style.backgroundSize).toBe('0.5pt 100%')
    expect(p.style.backgroundRepeat).toBe('no-repeat')
    // A bar is paragraph decoration even when there is no tab character and
    // the paragraph has multiple lines; its rule must not change text flow.
    editor.commands.setTextSelection(6)
    editor.commands.insertContent({ type: 'hardBreak' })
    expect(editor.view.dom.querySelector('p')!.style.backgroundSize).toBe('0.5pt 100%')
    const sheet = document.createElement('div')
    sheet.className = 'pv-page'
    sheet.append(editor.view.dom.cloneNode(true))
    const exported = await copySheet(sheet, holder)
    expect(exported.querySelector('p')!.style.backgroundSize).toBe('0.5pt 100%')
    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          ...bar,
          content: [{ type: 'text', text: 'No tab needed' }],
        },
      ],
    } as never)
    expect(editor.view.dom.querySelector('p')!.style.backgroundImage).toContain('linear-gradient')
    expect(editor.state.doc.textContent).toBe('No tab needed')
    editor.commands.updateAttributes('docParagraph', { indentLeft: 720 })
    expect(editor.view.dom.querySelector('p')!.style.backgroundPosition).toBe('104pt 0px')
  } finally {
    editor.destroy()
    vi.restoreAllMocks()
    if (oldRects) Object.defineProperty(Range.prototype, 'getClientRects', oldRects)
    else Reflect.deleteProperty(Range.prototype, 'getClientRects')
    preview.remove()
  }
})
