// SPDX-License-Identifier: Apache-2.0
// The agent's setDocumentInfo in Docs (docs/spec/document-info.md, Agents): stored as the
// Document properties dialog's OK stores it, the session's Info choice.
import { expect, it } from 'vitest'
import { undoDepth } from '@tiptap/pm/history'
import { addQueueAnchor } from '@gladoffice/docs-core/editor/ai-queue-anchors'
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

it('a queued edit cannot set the Info, and a stopped run stores none', async () => {
  const f = await fixture('01-styles-headings.docx')
  const file = () => f.controller.fileCtxRef.current
  const editor = f.controller.editor
  addQueueAnchor(editor, 'item', 1, 4)
  value(await f.adapter.surface.endRun({ runId: 'run' }))
  const batch = value(
    f.adapter.captureQueue([{ qid: 'item', instruction: 'Retitle', capturedText: 'x' }]),
  )
  await f.adapter.surface.inspect({})
  value(
    await f.adapter.surface.beginRun({
      runId: 'queued',
      attachmentIds: [],
      selectionId: batch.selectionId,
    }),
  )
  const queued = await f.adapter.surface.execute({
    runId: 'queued',
    call: {
      id: 'q',
      name: 'apply_ops',
      input: { ops: [{ op: 'setDocumentInfo', title: 'Not in the queue' }] },
    },
  })
  expect(queued).toMatchObject({ ok: false, code: 'forbidden' })
  expect(file().docInfo ?? null).toBeNull()
  value(await f.adapter.surface.endRun({ runId: 'queued' }))

  // stopped while the Info is read: nothing is stored
  await f.adapter.surface.inspect({})
  value(await f.adapter.surface.beginRun({ runId: 'stopped', attachmentIds: [] }))
  const pending = f.adapter.surface.execute({
    runId: 'stopped',
    call: {
      id: 's',
      name: 'apply_ops',
      input: { ops: [{ op: 'setDocumentInfo', title: 'Too late' }] },
    },
  })
  value(await f.adapter.surface.endRun({ runId: 'stopped' }))
  await pending
  expect(file().docInfo ?? null).toBeNull()
})

it('apply_ops takes set_document_info, the op under its other casing', async () => {
  const f = await fixture('01-styles-headings.docx')
  await f.call('apply_ops', { ops: [{ op: 'set_document_info', title: 'Under an alias' }] })
  expect(f.controller.fileCtxRef.current.docInfo).toMatchObject({ title: 'Under an alias' })
})
