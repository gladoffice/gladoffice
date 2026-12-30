// SPDX-License-Identifier: Apache-2.0
// Docs keyboard shortcuts pressed on the mounted editor, each checked by its effect on the
// document or the editor state (docs/testing/coverage.md; the Keyboard Shortcuts sheet's
// rows in apps/docs/src/renderer/shortcuts.ts, the handlers in document-effects.svelte.ts).
import { expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { closeHistory } from '@tiptap/pm/history'
import type { JSONContent } from '@tiptap/core'
import { fieldCodesPluginKey } from '@gladoffice/docs-core/editor/field-codes'
import { nativeRetirementDocs } from './helpers/native-retirement-docs'

vi.mock('react', () => {
  throw new Error('Docs shortcuts must not import React')
})

const text = (value: string, marks: JSONContent['marks'] = []): JSONContent => ({
  type: 'text',
  text: value,
  ...(marks.length ? { marks } : {}),
})
const paragraph = (...content: JSONContent[]): JSONContent => ({ type: 'docParagraph', content })

/** The mounted Docs root holding `blocks`, with the text from..to selected and history closed. */
async function docs(blocks: JSONContent[], from: number, to = from) {
  const view = await nativeRetirementDocs()
  const editor = view.controller.editor
  editor.commands.setContent({ type: 'doc', content: blocks })
  editor.commands.setTextSelection({ from, to })
  editor.view.dispatch(closeHistory(editor.state.tr))
  flushSync()
  return { ...view, editor }
}

const sized = (value: string) =>
  text(value, [{ type: 'docTextStyle', attrs: { sizeHalfPoints: 24 } }])
const size = (editor: { state: { doc: { firstChild: unknown } } }) =>
  (
    editor.state.doc.firstChild as {
      firstChild: { marks: { type: { name: string }; attrs: Record<string, unknown> }[] }
    }
  ).firstChild.marks.find((mark) => mark.type.name === 'docTextStyle')?.attrs.sizeHalfPoints

it.each([
  ['shrink-font', 'Comma', ',', { shiftKey: true }, 22],
  ['Dvorak shrink-font', 'KeyW', '<', { shiftKey: true }, 22],
  ['grow-font-1pt', 'BracketRight', ']', {}, 26],
  ['shrink-font-1pt', 'BracketLeft', '[', {}, 22],
] as const)(
  'Docs %s key changes the selected font size and undoes',
  async (_id, code, key, extra, expected) => {
    const view = await docs([paragraph(sized('Sized text'))], 1, 11)
    const before = view.editor.getJSON()
    expect(view.key(code, key, { ctrlKey: true, ...extra }).defaultPrevented).toBe(true)
    await vi.waitFor(() => expect(size(view.editor)).toBe(expected))
    expect(view.editor.getText()).toBe('Sized text')
    view.editor.commands.undo()
    expect(view.editor.getJSON()).toEqual(before)
  },
)

it.each([
  ['superscript', 'Period', '.', {}, 'superscript'],
  ['superscript', 'Equal', '+', { shiftKey: true }, 'superscript'],
  ['subscript', 'Comma', ',', {}, 'subscript'],
  ['Dvorak superscript', 'KeyE', '.', {}, 'superscript'],
] as const)(
  'Docs %s key %s toggles the vertical alignment of the selection',
  async (_id, code, key, extra, vertAlign) => {
    const view = await docs([paragraph(text('Raised text'))], 1, 7)
    expect(view.key(code, key, { ctrlKey: true, ...extra }).defaultPrevented).toBe(true)
    expect(view.editor.getAttributes('docTextStyle').vertAlign).toBe(vertAlign)
    view.key(code, key, { ctrlKey: true, ...extra })
    expect(view.editor.getAttributes('docTextStyle').vertAlign ?? null).toBeNull()
    expect(view.editor.getText()).toBe('Raised text')
  },
)

it.each([
  ['KeyI', 'i', 'italic'],
  ['KeyU', 'u', 'underline'],
] as const)('Docs %s key toggles %s on the selection and undoes', async (code, key, mark) => {
  const view = await docs([paragraph(text('Marked text'))], 1, 7)
  const before = view.editor.getJSON()
  expect(view.key(code, key, { ctrlKey: true }).defaultPrevented).toBe(true)
  expect(view.editor.isActive(mark)).toBe(true)
  view.editor.commands.undo()
  expect(view.editor.getJSON()).toEqual(before)
})

it('Docs Shift+F3 key walks the case of the selection and undoes', async () => {
  const view = await docs([paragraph(text('mixed words'))], 1, 12)
  const before = view.editor.getJSON()
  expect(view.key('F3', 'F3', { shiftKey: true }).defaultPrevented).toBe(true)
  expect(view.editor.getText()).toBe('MIXED WORDS')
  view.editor.commands.undo()
  expect(view.editor.getJSON()).toEqual(before)
  view.editor.commands.setTextSelection({ from: 1, to: 12 })
  view.key('F3', 'F3', { shiftKey: true })
  view.key('F3', 'F3', { shiftKey: true })
  expect(view.editor.getText()).toBe('Mixed Words')
  view.key('F3', 'F3', { shiftKey: true })
  expect(view.editor.getText()).toBe('mixed words')
})

it('Docs Ctrl+Space key clears the character formatting of the selection', async () => {
  const view = await docs(
    [paragraph(text('Formatted', [{ type: 'bold' }, { type: 'italic' }]))],
    1,
    10,
  )
  expect(view.key('Space', ' ', { ctrlKey: true }).defaultPrevented).toBe(true)
  const run = view.editor.state.doc.firstChild!.firstChild!
  expect(run.text).toBe('Formatted')
  expect(run.marks).toEqual([])
})

it('Docs Ctrl+M and Ctrl+Shift+M keys indent and outdent the paragraph', async () => {
  const view = await docs([paragraph(text('Indented paragraph'))], 3)
  expect(view.key('KeyM', 'm', { ctrlKey: true }).defaultPrevented).toBe(true)
  expect(view.editor.state.doc.firstChild!.attrs.indentLeft).toBe(720)
  view.key('KeyM', 'M', { ctrlKey: true, shiftKey: true })
  expect(view.editor.state.doc.firstChild!.attrs.indentLeft).toBeNull()
  expect(view.editor.getText()).toBe('Indented paragraph')
})

it('Docs letter keys follow the layout: AZERTY Ctrl+A and Dvorak Ctrl+; keep the paragraph formatting', async () => {
  const attrs = { align: 'center', lineSpacing: 2, indentLeft: 720 }
  const view = await docs([{ type: 'docParagraph', attrs, content: [text('Titre')] }], 3)
  const block = () => view.editor.state.doc.firstChild!.attrs
  // AZERTY: A is on the Q key, Q on the A key, the comma on the M key
  view.key('KeyQ', 'a', { ctrlKey: true })
  expect(block()).toMatchObject(attrs)
  view.key('KeyM', ',', { ctrlKey: true })
  expect(block()).toMatchObject(attrs)
  // Dvorak: the apostrophe is on the Q key
  view.key('KeyQ', "'", { ctrlKey: true })
  expect(block()).toMatchObject(attrs)
  view.key('KeyA', 'q', { ctrlKey: true })
  expect(block()).toMatchObject({ align: null, lineSpacing: null, indentLeft: null })
})

it.each([
  ['Dvorak Ctrl+V', 'Period', 'v', false],
  ['Dvorak Ctrl+W', 'Comma', 'w', false],
  ['Dvorak Ctrl+L', 'KeyP', 'l', true],
  ['German Ctrl++', 'BracketRight', '+', true],
  ['German Ctrl+-', 'Slash', '-', true],
] as const)('Docs %s is not the shortcut of its US key', async (_name, code, key, claimed) => {
  const view = await docs([paragraph(sized('Sized text'))], 1, 6)
  expect(view.key(code, key, { ctrlKey: true }).defaultPrevented).toBe(claimed)
  await new Promise((resolve) => setTimeout(resolve, 50))
  flushSync()
  expect(size(view.editor)).toBe(24)
  expect(view.editor.getAttributes('docTextStyle').vertAlign ?? null).toBeNull()
  expect(document.querySelector('[role=dialog], dialog')).toBeNull()
})

it('Docs letter keys work on a layout without Latin letters, by the place of the key', async () => {
  const view = await docs([paragraph(text('Заголовок'))], 3)
  const block = () => view.editor.state.doc.firstChild!.attrs
  expect(view.key('KeyE', 'у', { ctrlKey: true }).defaultPrevented).toBe(true)
  expect(block().align).toBe('center')
  view.key('KeyQ', 'й', { ctrlKey: true })
  expect(block().align).toBeNull()
  view.key('KeyF', 'а', { ctrlKey: true })
  await vi.waitFor(() => expect(view.controller.showFind).toBe(true))
})

it('Docs Ctrl+Q key clears the direct paragraph formatting and keeps the text', async () => {
  const view = await docs(
    [
      {
        type: 'docParagraph',
        attrs: { align: 'center', lineSpacing: 2, indentLeft: 720 },
        content: [text('Formatted paragraph')],
      },
    ],
    3,
  )
  expect(view.key('KeyQ', 'q', { ctrlKey: true }).defaultPrevented).toBe(true)
  const block = view.editor.state.doc.firstChild!
  expect(block.attrs.align).toBeNull()
  expect(block.attrs.lineSpacing).toBeNull()
  expect(block.attrs.indentLeft).toBeNull()
  expect(block.textContent).toBe('Formatted paragraph')
})

it('Docs Ctrl+Alt+1..3 and Ctrl+Alt+0 keys apply the heading styles and Normal', async () => {
  const view = await docs([paragraph(text('Styled block'))], 3)
  for (const level of [1, 2, 3]) {
    const event = view.key(`Digit${level}`, String(level), { ctrlKey: true, altKey: true })
    expect(event.defaultPrevented).toBe(true)
    const block = view.editor.state.doc.firstChild!
    expect(block.type.name).toBe('docHeading')
    expect(block.attrs.level).toBe(level)
  }
  view.key('Digit0', '0', { ctrlKey: true, altKey: true })
  expect(view.editor.state.doc.firstChild!.type.name).toBe('docParagraph')
  expect(view.editor.getText()).toBe('Styled block')
})

it('Docs Alt+Shift+ArrowDown key moves the paragraph down and undoes', async () => {
  const view = await docs([paragraph(text('one')), paragraph(text('two'))], 2)
  const before = view.editor.getJSON()
  view.key('ArrowDown', 'ArrowDown', { altKey: true, shiftKey: true })
  expect(view.editor.state.doc.child(0).textContent).toBe('two')
  expect(view.editor.state.doc.child(1).textContent).toBe('one')
  view.editor.commands.undo()
  expect(view.editor.getJSON()).toEqual(before)
})

it('Docs Ctrl+Shift+E key turns Track Changes on and off', async () => {
  const view = await docs([paragraph(text('Tracked'))], 3)
  expect(view.controller.trackChanges).toBe(false)
  expect(view.key('KeyE', 'E', { ctrlKey: true, shiftKey: true }).defaultPrevented).toBe(true)
  expect(view.controller.trackChanges).toBe(true)
  // a typed insertion is now recorded as a revision
  view.editor.commands.insertContent('X')
  expect(JSON.stringify(view.editor.getJSON())).toContain('"ins"')
  view.key('KeyE', 'E', { ctrlKey: true, shiftKey: true })
  expect(view.controller.trackChanges).toBe(false)
})

it('Docs Ctrl+Shift+G key opens Word Count with the document statistics', async () => {
  const view = await docs([paragraph(text('three counted words'))], 3)
  expect(view.key('KeyG', 'G', { ctrlKey: true, shiftKey: true }).defaultPrevented).toBe(true)
  await vi.waitFor(() =>
    expect(view.target.querySelector('[role="dialog"]')?.textContent).toMatch(/Words\D*3/),
  )
})

it('Docs F9 key updates stale field results and Alt+F9 shows every field code', async () => {
  const field = (value: string, instr: string) =>
    text(value, [{ type: 'instrField', attrs: { instr } }])
  const view = await docs([paragraph(text('Dated '), field('1999-01-01', 'DATE'))], 2)
  expect(view.key('F9', 'F9', {}).defaultPrevented).toBe(true)
  const dated = view.editor.state.doc.firstChild!.lastChild!
  expect(dated.text).toBe(view.controller.fieldValue('DATE'))
  expect(dated.text).not.toBe('1999-01-01')
  expect(dated.marks.some((mark) => mark.type.name === 'instrField')).toBe(true)
  const shown = () =>
    fieldCodesPluginKey
      .getState(view.editor.state)!
      .decos.find(undefined, undefined, (spec) => typeof spec.key === 'string').length
  expect(shown()).toBe(0)
  const doc = view.editor.state.doc
  expect(view.key('F9', 'F9', { altKey: true }).defaultPrevented).toBe(true)
  expect(shown()).toBe(1)
  expect(view.editor.state.doc.eq(doc)).toBe(true)
  view.key('F9', 'F9', { altKey: true })
  expect(shown()).toBe(0)
})

it('Docs Cmd+8 key (the Mac chord) toggles the formatting marks', async () => {
  const view = await docs([paragraph(text('Marks'))], 2)
  expect(view.controller.showMarks).toBe(false)
  expect(view.key('Digit8', '8', { metaKey: true }).defaultPrevented).toBe(true)
  expect(view.controller.showMarks).toBe(true)
  view.key('Digit8', '8', { metaKey: true })
  expect(view.controller.showMarks).toBe(false)
})

it('Docs Ctrl+A key selects the whole document', async () => {
  const view = await docs([paragraph(text('first')), paragraph(text('second'))], 2)
  view.key('KeyA', 'a', { ctrlKey: true })
  const { from, to } = view.editor.state.selection
  expect(view.editor.state.doc.textBetween(from, to, '|')).toBe('first|second')
})
