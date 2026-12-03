// SPDX-License-Identifier: Apache-2.0
// The agent's setDocumentInfo in Docs (docs/spec/document-info.md, Agents): stored as the
// Document properties dialog's OK stores it, the session's Info choice.
import { expect, it } from 'vitest'
import { undoDepth } from '@tiptap/pm/history'
import { isDocDirty } from '../src/renderer/doc-dirty'
import { fixture, value } from './helpers/agent-controller-fixture'

it("the agent's setDocumentInfo stores the Info as the dialog does and the context shows it", async () => {
  const f = await fixture('01-styles-headings.docx')
  const file = () => f.controller.fileCtxRef.current
  const depth = undoDepth(f.controller.editor.state)
  expect(isDocDirty(file())).toBe(false)

  // a refused op changes nothing and names the field to use
  const refused = value(
    await f.adapter.surface.execute({
      runId: 'run',
      call: {
        id: 'bad',
        name: 'apply_ops',
        input: { ops: [{ op: 'setDocumentInfo', author: 'Ada' }] },
      },
    }),
  )
  expect(refused.isError).toBe(true)
  expect(refused.output).toContain('use authors')
  expect(file().docInfo ?? null).toBeNull()

  const ops = [
    {
      op: 'setDocumentInfo',
      title: 'Harbour report',
      authors: [{ name: 'Ada Lovelace' }],
      keywords: ['boats', 'tides'],
      company: 'Port Ltd',
    },
  ]
  await f.call('apply_ops', { ops, dryRun: true })
  expect(file().docInfo ?? null).toBeNull()

  await f.call('apply_ops', { ops })
  expect(file().docInfo).toMatchObject({
    title: 'Harbour report',
    authors: [{ name: 'Ada Lovelace' }],
    keywords: ['boats', 'tides'],
    company: 'Port Ltd',
  })
  // unsaved, as after the dialog's OK, and not an undo step
  expect(isDocDirty(file())).toBe(true)
  expect(undoDepth(f.controller.editor.state)).toBe(depth)

  // the fields not given stay; an emptied one is removed
  await f.call('apply_ops', { ops: [{ op: 'setDocumentInfo', company: '' }] })
  expect(file().docInfo).toMatchObject({
    title: 'Harbour report',
    keywords: ['boats', 'tides'],
    authors: [{ name: 'Ada Lovelace' }],
  })
  expect(file().docInfo).not.toHaveProperty('company')

  const context = (await f.call('get_document_context', {})).output
  expect(context).toContain('Info: {"title":"Harbour report"')
})
