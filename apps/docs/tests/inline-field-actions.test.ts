// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Editor, Extension } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { mountHfEditor, type HfEditorHandle } from '@gladoffice/docs-core/editor/hf-editor'
import { getActiveSubEditor, setActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { collectFields } from '@gladoffice/docs-core/editor/field-codes'
import { insertInlineField } from '../src/renderer/inline-field-actions'

vi.mock('react', () => {
  throw new Error('Field routing must remain framework-free')
})
const editors: Editor[] = [],
  strips: HfEditorHandle[] = []
beforeEach(() => {
  // jsdom cannot measure Range rectangles for deferred scrollIntoView.
  vi.stubGlobal(
    'requestAnimationFrame',
    vi.fn(() => 0),
  )
  setActiveSubEditor(null)
})
afterEach(() => {
  for (const strip of strips.splice(0)) strip.discard()
  for (const editor of editors.splice(0)) if (!editor.isDestroyed) editor.destroy()
  setActiveSubEditor(null)
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})
function owner(supported = true, extra: Extension[] = []) {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: [
      ...editorExtensions.filter((extension) => supported || extension.name !== 'instrField'),
      ...extra,
    ],
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'Body' }] }],
    },
  })
  editors.push(editor)
  editor.view.setProps({ handleScrollToSelection: () => true })
  editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  return editor
}
function header() {
  const handle = mountHfEditor(document.body.appendChild(document.createElement('div')), {
    value: { text: 'Header' },
    pageNo: '1',
    pageTotal: '1',
    spellcheck: false,
    onCommit: () => {},
    onExit: () => {},
  })
  strips.push(handle)
  handle.editor.view.setProps({ handleScrollToSelection: () => true })
  handle.editor.commands.setTextSelection(handle.editor.state.doc.content.size - 1)
  handle.editor.view.focus()
  expect(getActiveSubEditor()).toBe(handle.editor)
  return handle.editor
}
it('inserts a body field with its instruction and cached result and supports undo', () => {
  const editor = owner(),
    original = editor.state.doc
  const instruction = 'DATE \\@ "yyyy-MM-dd"'
  expect(insertInlineField(editor, instruction, '2026-10-09', () => true)).toBe(true)
  expect(editor.getText()).toBe('Body2026-10-09')
  expect(collectFields(editor.state.doc).map((field) => field.instr)).toEqual([instruction])
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.eq(original)).toBe(true)
  expect(insertInlineField(editor, 'AUTHOR', '', () => true)).toBe(true)
  expect(editor.getText()).toBe('Body ')
  editor.commands.insertContent('plain')
  expect(editor.state.doc.lastChild?.lastChild?.text).toBe('plain')
  expect(
    editor.state.doc.lastChild?.lastChild?.marks.some((mark) => mark.type.name === 'instrField'),
  ).toBe(false)
})
it('inserts into the actual active header/footer editor without changing body content or history', () => {
  const body = owner(),
    bodyBefore = body.state.doc,
    target = header(),
    headerBefore = target.state.doc
  expect(insertInlineField(body, 'TIME', '12:34', () => true)).toBe(true)
  expect(target.getText()).toBe('Header12:34')
  expect(collectFields(target.state.doc).map((field) => field.instr)).toEqual(['TIME'])
  expect(body.state.doc.eq(bodyBefore)).toBe(true)
  expect(body.can().undo()).toBe(false)
  expect(target.commands.undo()).toBe(true)
  expect(target.state.doc.eq(headerBefore)).toBe(true)
  expect(body.state.doc.eq(bodyBefore)).toBe(true)
})
it('evaluates live permission for every field insertion', () => {
  const body = owner(),
    target = header(),
    before = target.state.doc
  let allowed = false
  const canEdit = () => allowed
  expect(insertInlineField(body, 'DATE', 'Denied', canEdit)).toBe(false)
  expect(target.state.doc.eq(before)).toBe(true)
  allowed = true
  expect(insertInlineField(body, 'DATE', 'Allowed', canEdit)).toBe(true)
  allowed = false
  const afterAllowed = target.state.doc
  expect(insertInlineField(body, 'TIME', 'Denied', canEdit)).toBe(false)
  expect(target.state.doc.eq(afterAllowed)).toBe(true)
})
it('rejects a read-only owner even when its active header/footer is editable', () => {
  const body = owner(),
    target = header(),
    before = target.state.doc
  body.setEditable(false)
  expect(insertInlineField(body, 'DATE', 'Denied', () => true)).toBe(false)
  expect(target.state.doc.eq(before)).toBe(true)
  expect(body.getText()).toBe('Body')
})
it('rejects a read-only active target without falling back to the body', () => {
  const body = owner(),
    target = header(),
    before = target.state.doc
  target.setEditable(false)
  expect(insertInlineField(body, 'DATE', 'Denied', () => true)).toBe(false)
  expect(target.state.doc.eq(before)).toBe(true)
  expect(body.getText()).toBe('Body')
  expect(body.can().undo()).toBe(false)
})
it('rejects a destroyed owner before accessing its editor state', () => {
  const body = owner(),
    target = header(),
    before = target.state.doc
  body.destroy()
  expect(insertInlineField(body, 'DATE', 'Denied', () => true)).toBe(false)
  expect(insertInlineField(null, 'DATE', 'Denied', () => true)).toBe(false)
  expect(target.state.doc.eq(before)).toBe(true)
})
it.each(['main', 'active'])(
  'rejects an unsupported main or active schema without mutation: %s',
  (route) => {
    const body = owner(route === 'active'),
      unsupported = route === 'active' ? owner(false) : body
    if (route === 'active') setActiveSubEditor(unsupported)
    const before = unsupported.state.doc
    expect(insertInlineField(body, 'DATE', 'Denied', () => true)).toBe(false)
    expect(unsupported.state.doc.eq(before)).toBe(true)
    expect(body.getText()).toBe('Body')
  },
)
it('returns false when the editor rejects the field transaction', () => {
  const rejection = Extension.create({
    name: 'rejectEdits',
    addProseMirrorPlugins: () => [
      new Plugin({ filterTransaction: (transaction) => !transaction.docChanged }),
    ],
  })
  const body = owner(true, [rejection])
  expect(insertInlineField(body, 'DATE', 'Rejected', () => true)).toBe(false)
  expect(body.getText()).toBe('Body')
  expect(body.can().undo()).toBe(false)
})
