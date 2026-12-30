// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-browser-entry.md: what is typed in a block's own text is an edit of the document
// from its first letter, not only once the caret has left the block.
import { flushSync } from 'svelte'
import { strFromU8, unzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { buildDocx, NESTED_TABLE_XML } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { installEditState } from '../src/web/edit-state'
import { fixture } from './helpers/agent-controller-fixture'

const mark = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
const run = (text: string) => `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`
const FIELDS = `<w:p>${run('Table ')}${mark('begin')}<w:r><w:instrText> DOCPROPERTY Table </w:instrText></w:r>${mark('separate')}${run('2')}${mark('end')}${run(' Costs')}</w:p>`
const EQUATION = '<w:p><m:oMath><m:r><m:t>a</m:t></m:r></m:oMath></w:p>'

it.each([
  ['a block shown by its fields', FIELDS, '.doc-field-text'],
  ['a nested table', NESTED_TABLE_XML, '.doc-nested-table td'],
  ['an equation', EQUATION, '.doc-formula-token'],
])(
  'text still being typed in %s is unsaved, puts the recovery copy off and is in the saved file',
  async (_, bodyXml, selector) => {
    const { controller } = await fixture(await buildDocx({ bodyXml }))
    const scope = window as Window & { gladofficeWeb?: { isEditing(): boolean } }
    const uninstall = installEditState()
    let finished = 0
    const onFinished = () => finished++
    window.addEventListener('gladoffice-edit-finished', onFinished)
    try {
      expect(controller.hasUnsavedChanges).toBe(false)
      const text = controller.editor.view.dom.querySelector<HTMLElement>(selector)!
      const line = text.querySelector('div') ?? text
      line.textContent = 'ZZZ'
      text.dispatchEvent(new Event('input', { bubbles: true }))
      flushSync()
      expect(controller.hasUnsavedChanges).toBe(true)
      expect(scope.gladofficeWeb!.isEditing()).toBe(true)

      const file = await controller.serializeDocument()
      expect(strFromU8(unzipSync(file.bytes)['word/document.xml']!)).toContain('ZZZ')
      expect(scope.gladofficeWeb!.isEditing()).toBe(false)
      expect(finished).toBe(1)
      controller.adoptSavedFile({ id: 'f', name: 'F.docx', bytes: file.bytes }, file)
      flushSync()
      expect(controller.hasUnsavedChanges).toBe(false)
    } finally {
      window.removeEventListener('gladoffice-edit-finished', onFinished)
      uninstall()
    }
  },
)

it('a block that goes with text still being typed in it leaves no edit open', async () => {
  const { controller } = await fixture(await buildDocx({ bodyXml: FIELDS + FIELDS }))
  const text = controller.editor.view.dom.querySelector<HTMLElement>('.doc-field-text')!
  text.dispatchEvent(new Event('input', { bubbles: true }))
  controller.editor.commands.setNodeSelection(0)
  controller.editor.commands.deleteSelection()
  controller.editor.commands.undo()
  flushSync()
  expect(controller.hasUnsavedChanges).toBe(false)
})
