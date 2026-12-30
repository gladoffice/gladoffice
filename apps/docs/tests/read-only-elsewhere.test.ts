// SPDX-License-Identifier: Apache-2.0
// The file is edited in another window (docs/spec/shell.md, Same file in several windows):
// Docs shows it in Read mode, and Edit here leaves Read mode unless the user chose it.
import { flushSync } from 'svelte'
import { expect, it } from 'vitest'
import { parseDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { fixture } from './helpers/agent-controller-fixture'

const BODY = '<w:p><w:r><w:t>First line</w:t></w:r></w:p>'

it('a document loaded in a window without the right to edit stays in Read mode until Edit here', async () => {
  const { controller } = await fixture()
  const { editor } = controller
  // the shell's word comes while the file still loads
  controller.setLockedElsewhere(true)
  const docxBytes = await buildDocx({ bodyXml: BODY })
  await controller.initializeDocument({
    file: { id: 'shared', name: 'shared.docx' },
    docxBytes,
    parsed: await parseDocx(docxBytes),
  })
  flushSync()
  expect(editor.getText()).toContain('First line')
  expect([controller.readMode, editor.isEditable]).toEqual([true, false])
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  controller.setReadMode(false)
  flushSync()
  expect([controller.readMode, editor.isEditable]).toEqual([true, false])
  controller.setLockedElsewhere(false)
  flushSync()
  expect([controller.readMode, editor.isEditable]).toEqual([false, true])
})

it('drafts are committed before the right to edit goes, and nothing edits the document after', async () => {
  const { controller } = await fixture()
  const { editor } = controller
  editor.commands.insertContentAt(1, 'Typed ')
  const draft = () => editor.commands.insertContentAt(1, 'Draft ')
  window.addEventListener('ai-docs-commit-tables', draft)
  controller.setLockedElsewhere(true)
  window.removeEventListener('ai-docs-commit-tables', draft)
  flushSync()
  const text = editor.getText()
  expect(text).toContain('Draft Typed ')
  // Undo by an assistant in another tab, a picture dragged, a field updated in Page Preview
  controller.setShowPagePreview(true)
  editor.commands.undo()
  editor.view.dispatch(editor.state.tr.insertText('late', 1))
  expect(editor.getText()).toBe(text)
  controller.setLockedElsewhere(false)
  editor.commands.undo()
  expect(editor.getText()).not.toBe(text)
})

it("Ctrl+F in Read mode is the browser's own search, as the panel is not shown", async () => {
  const { controller } = await fixture()
  const find = () => {
    const event = new KeyboardEvent('keydown', {
      code: 'KeyF',
      key: 'f',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    })
    controller.editor.view.dom.dispatchEvent(event)
    flushSync()
    return [event.defaultPrevented, controller.showFind]
  }
  controller.setLockedElsewhere(true)
  flushSync()
  expect(find()).toEqual([false, false])
  controller.setLockedElsewhere(false)
  flushSync()
  expect(find()).toEqual([true, true])
})

it('Edit here keeps the Read mode the user chose', async () => {
  const { controller } = await fixture()
  controller.setReadMode(true)
  controller.setLockedElsewhere(true)
  controller.setLockedElsewhere(false)
  flushSync()
  expect([controller.readMode, controller.editor.isEditable]).toEqual([true, false])
})
