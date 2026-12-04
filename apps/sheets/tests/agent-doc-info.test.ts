// SPDX-License-Identifier: Apache-2.0
// The agent's setDocumentInfo in Sheets (docs/spec/document-info.md, Agents): stored through
// the bridge's docInfo, the path of the Document properties dialog's OK.
import { afterEach, expect, it } from 'vitest'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
import { value, workbookFixture } from './shared-agent-fixture'

const fixtures: ReturnType<typeof workbookFixture>[] = []
afterEach(() => fixtures.splice(0).forEach((entry) => entry.dispose()))

it("the agent's setDocumentInfo stores the Info as the dialog does and the context shows it", async () => {
  // the bridge's docInfo (bridge.ts): the session's choice, else the workbook's as opened
  let chosen: DocInfo | undefined
  let dirty = false
  const docInfo = {
    read: async (): Promise<DocInfo> => chosen ?? { title: 'Budget', company: 'Acme' },
    choose(info: DocInfo) {
      chosen = info
      dirty = true
    },
  }
  const f = workbookFixture(true, false, undefined, undefined, undefined, { info: () => docInfo })
  fixtures.push(f)
  await f.begin()

  // a refused op changes nothing and names the field to use
  const refused = value(
    await f.execute({ summary: 'Info', operations: [{ op: 'setDocumentInfo', author: 'Ada' }] }),
  )
  expect(refused.isError).toBe(true)
  expect(refused.output).toContain('use authors')
  // not alone in its call
  const mixed = value(
    await f.execute({
      summary: 'Info',
      operations: [
        { op: 'setDocumentInfo', title: 'x' },
        { op: 'setCell', sheetId: 'data', address: 'B1', value: 1 },
      ],
    }),
  )
  expect(mixed.isError).toBe(true)
  expect(chosen).toBeUndefined()
  expect(dirty).toBe(false)

  const done = value(
    await f.execute({
      summary: 'Info',
      operations: [
        {
          op: 'setDocumentInfo',
          authors: [{ name: 'Ada Lovelace' }],
          keywords: ['plan'],
          company: '',
        },
      ],
    }),
  )
  expect(done.isError).not.toBe(true)
  // the fields given set, the emptied removed, the others kept; the workbook is unsaved
  expect(chosen).toEqual({
    title: 'Budget',
    keywords: ['plan'],
    authors: [{ name: 'Ada Lovelace' }],
  })
  expect(dirty).toBe(true)
  // not an undo step: the run's Undo leaves the Info as chosen
  expect(done.mutated).toBe(false)

  const context = value(
    await f.surface.execute({
      runId: 'run',
      call: { id: 'ctx', name: 'get_workbook_context', input: {} },
    }),
  )
  expect(context.output).toContain('Info: {"title":"Budget"')
  f.end()
  await f.surface.undoRun({ runId: 'run' })
  expect(chosen).toMatchObject({ title: 'Budget' })
})

it('propose_operations takes set_document_info, the op under its other casing', async () => {
  let chosen: DocInfo | undefined
  const docInfo = {
    read: async (): Promise<DocInfo> => chosen ?? {},
    choose(info: DocInfo) {
      chosen = info
    },
  }
  const f = workbookFixture(true, false, undefined, undefined, undefined, { info: () => docInfo })
  fixtures.push(f)
  await f.begin()
  const done = value(
    await f.execute({
      summary: 'Info',
      operations: [{ op: 'set_document_info', title: 'Under an alias' }],
    }),
  )
  expect(done.isError).not.toBe(true)
  expect(chosen).toEqual({ title: 'Under an alias' })
  f.end()
})

it('a run stopped while the Info loads stores nothing', async () => {
  let chosen: DocInfo | undefined
  let loaded!: (info: DocInfo) => void
  let reading!: () => void
  const read = new Promise<void>((resolve) => (reading = resolve))
  const docInfo = {
    read: (): Promise<DocInfo> => {
      reading()
      return new Promise<DocInfo>((resolve) => (loaded = resolve))
    },
    choose(info: DocInfo) {
      chosen = info
    },
  }
  const f = workbookFixture(true, false, undefined, undefined, undefined, { info: () => docInfo })
  fixtures.push(f)
  await f.begin()
  const pending = f.execute({
    summary: 'Info',
    operations: [{ op: 'setDocumentInfo', title: 'Too late' }],
  })
  await read
  // stop the run while the workbook's Info is still loading
  const ended = f.end()
  loaded({ title: 'Budget' })
  const reply = await pending
  await ended
  expect(reply.ok).toBe(false)
  expect(chosen).toBeUndefined()
})
