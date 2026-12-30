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

it('Edit here keeps the Read mode the user chose', async () => {
  const { controller } = await fixture()
  controller.setReadMode(true)
  controller.setLockedElsewhere(true)
  controller.setLockedElsewhere(false)
  flushSync()
  expect([controller.readMode, controller.editor.isEditable]).toEqual([true, false])
})
