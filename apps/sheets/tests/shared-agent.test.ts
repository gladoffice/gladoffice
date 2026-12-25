// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { OfficeFile } from '@gladoffice/platform'
import { SAVE_THROUGH_WORKSPACE } from '@gladoffice/platform/agent-surface'
import { value, workbookFixture } from './shared-agent-fixture'
const fixtures: ReturnType<typeof workbookFixture>[] = []
const fixture = (full = true, extra: Parameters<typeof workbookFixture>[5] = {}) => {
  const result = workbookFixture(full, false, undefined, undefined, undefined, extra)
  fixtures.push(result)
  return result
}
afterEach(() => {
  fixtures.splice(0).forEach((entry) => entry.dispose())
})
const edit = (address: string, v: number) => ({
  summary: `Write ${address}`,
  operations: [{ op: 'setCell', sheetId: 'data', address, value: v }],
})
describe('shared Sheets agent', () => {
  for (const full of [true, false])
    it(`Sheets run undo reverts the run while it is the latest change (${full ? 'full' : 'streaming'})`, async () => {
      const f = fixture(full)
      await f.begin()
      const first = value(await f.execute(edit('A1', 7)))
      expect(first.isError).not.toBe(true)
      expect(first.mutated).toBe(true)
      value(await f.execute(edit('B1', 8)))
      expect(f.state.editJournal.cells.get('data')?.get('0:0')?.value).toBe(7)
      await f.end()
      const sheet = f.workbook.getSheetBySheetId('data')!
      expect(await f.undo()).toBe('undone')
      expect(sheet.getRange('A1').getValue()).toBe(2)
      expect(sheet.getRange('B1').getValue()).toBeFalsy()
      expect(f.state.editJournal.cells.get('data')?.get('0:0')?.value).toBe(2)
      expect(await f.undo()).toBe('gone')
    })
  it('Sheets run undo reverts a value and a format written to the same cell in one plan', async () => {
    const f = fixture()
    await f.begin()
    const result = value(
      await f.execute({
        summary: 'Write and format A1',
        operations: [
          { op: 'setCell', sheetId: 'data', address: 'A1', value: 9 },
          { op: 'formatRange', sheetId: 'data', range: 'A1', format: { bold: true } },
        ],
      }),
    )
    expect(result.mutated).toBe(true)
    const a1 = f.workbook.getSheetBySheetId('data')!.getRange('A1')
    expect(a1.getValue()).toBe(9)
    expect(a1.getCellStyleData()?.bl).toBe(1)
    await f.end()
    // The batch undoes newer commands first: the format, then the value.
    expect(await f.undo()).toBe('undone')
    expect(a1.getValue()).toBe(2)
    expect(a1.getCellStyleData()?.bl).not.toBe(1)
  })
  it('Sheets run undo answers not-latest after a manual edit', async () => {
    const f = fixture()
    await f.begin()
    value(await f.execute(edit('A1', 7)))
    await f.end()
    const sheet = f.workbook.getSheetBySheetId('data')!
    sheet.getRange('B1').setValue(99)
    expect(await f.undo()).toBe('not-latest')
    expect(sheet.getRange('A1').getValue()).toBe(7)
    expect(sheet.getRange('B1').getValue()).toBe(99)
  })
  it('cell addresses after a manual edit are refused until the agent reads again', async () => {
    const f = fixture()
    await f.begin()
    value(await f.execute(edit('A2', 5)))
    const sheet = f.workbook.getSheetBySheetId('data')!
    // the person inserts a row by hand: what was A2 is A3 now
    sheet.insertRowBefore(0)
    expect(sheet.getRange('A3').getValue()).toBe(5)
    const refused = await f.execute(edit('A2', 6))
    expect(refused).toMatchObject({ ok: false, code: 'stale' })
    expect(!refused.ok && refused.message).toContain('Read the document again')
    expect(sheet.getRange('A2').getValue()).toBe(2)
    value(
      await f.surface.execute({
        runId: 'run',
        call: { id: 'read', name: 'read_range', input: { range: 'A1:A3' } },
      }),
    )
    expect(value(await f.execute(edit('A3', 6))).mutated).toBe(true)
    // the run's own edits never count
    expect(value(await f.execute(edit('A4', 7))).mutated).toBe(true)
    expect(sheet.getRange('A3').getValue()).toBe(6)
  })
  it('a person who types three times between reads ends the run, and a pause lets it go on', async () => {
    const f = fixture()
    await f.begin()
    const sheet = f.workbook.getSheetBySheetId('data')!
    const outcomes: boolean[] = []
    for (let round = 0; round < 6; round++) {
      const read = { id: 'read', name: 'read_range', input: { range: 'A1:B9' } }
      value(await f.surface.execute({ runId: 'run', call: read }))
      if (round < 3) sheet.getRange('A5').setValue(`typed ${round}`)
      const reply = await f.execute(edit('C1', round))
      outcomes.push(reply.ok)
      if (round === 2) expect(!reply.ok && reply.message).toContain('still editing')
    }
    expect(outcomes).toEqual([false, false, false, true, true, true])
    expect(sheet.getRange('A5').getValue()).toBe('typed 2')
  })
  it('Sheets edits apply in a streaming workbook', async () => {
    const f = fixture(false)
    await f.begin()
    const result = value(await f.execute(edit('C3', 5)))
    expect(result.mutated).toBe(true)
    expect(f.workbook.getSheetBySheetId('data')!.getRange('C3').getValue()).toBe(5)
  })
})

describe('Sheets session guards', () => {
  it('Sheets invalid DSL leaves model, journal and history unchanged', async () => {
    const f = fixture()
    await f.begin()
    const result = value(
      await f.execute({
        summary: 'Invalid',
        operations: [{ op: 'setCell', sheetId: 'missing', address: 'A1', value: 8 }],
      }),
    )
    expect(result.isError).toBe(true)
    expect(result.mutated).toBe(false)
    expect(f.state.editJournal.cells.size).toBe(0)
    await f.end()
    expect(await f.undo()).toBe('gone')
  })
  it('Sheets source replacement makes earlier runs gone', async () => {
    const f = fixture()
    await f.begin()
    value(await f.execute(edit('A1', 7)))
    await f.end()
    f.refs.lazyWorkbookRef.current = {
      ...f.state,
      editJournal: structuredClone(f.state.editJournal),
    }
    expect(await f.undo()).toBe('gone')
  })
  it('a read-only workbook refuses edits', async () => {
    const f = fixture()
    f.setEditable(false)
    const context = value(await f.surface.inspect({}))
    expect(context.manifest.tools.some((tool) => tool.name === 'propose_operations')).toBe(false)
    await f.begin()
    expect(await f.execute(edit('A1', 7))).toMatchObject({ ok: false, code: 'forbidden' })
  })
})

describe('Sheets CSV output', () => {
  it('create_document opens the sheet as a new unsaved CSV tab', async () => {
    const openNew = vi.fn<(file: OfficeFile) => void>()
    const f = fixture(true, { openNew })
    const context = value(await f.surface.inspect({}))
    expect(context.manifest.tools.some((tool) => tool.name === 'create_document')).toBe(true)
    await f.begin()
    const result = value(
      await f.surface.execute({
        runId: 'run',
        call: { id: 'csv', name: 'create_document', input: { sheetId: 'data', title: 'Copy' } },
      }),
    )
    expect(result.isError).not.toBe(true)
    expect(result.mutated).toBeFalsy()
    expect(openNew).toHaveBeenCalledOnce()
    const file = openNew.mock.calls[0]![0]
    expect(file.name).toBe('Copy.csv')
    expect(file.mimeType).toBe('text/csv')
    expect(new TextDecoder().decode(file.bytes)).toContain('2')
    await f.end()
    expect(await f.undo()).toBe('gone')
  })
  it('create_document is not offered without openNew', async () => {
    const f = fixture()
    const context = value(await f.surface.inspect({}))
    expect(context.manifest.tools.some((tool) => tool.name === 'create_document')).toBe(false)
  })
})

describe('Sheets token budget', () => {
  it('the Sheets manifest stays within its byte budget', async () => {
    // with the CSV output tool: the largest Sheets catalog (docs/spec/agent-editors.md)
    const f = fixture(true, { openNew: vi.fn() })
    const { manifest } = value(await f.surface.inspect({}))
    expect(manifest.tools.map((tool) => tool.name)).toContain('guide')
    expect(manifest.systemPrompt).toContain('guide <topic>')
    const bytes = JSON.stringify(manifest).length
    // 19.1 KB with the workbook prompt (14.1 KB with a one-paragraph prompt, 2026-10-17)
    expect(bytes).toBeLessThanOrEqual(20_000)
  })
  it('the dock prompt is the workbook guidance: citations, no scratch cells, asking, scope', async () => {
    const f = fixture()
    const { systemPrompt } = value(await f.surface.inspect({})).manifest
    expect(systemPrompt).toContain('sheetnav://')
    expect(systemPrompt).toContain('Never write scratch, probe or helper cells')
    expect(systemPrompt).toContain('When a request is vague')
    expect(systemPrompt).toContain('Work on the active sheet')
    // the editor prompt sends saving and exporting to the workspace tools
    expect(systemPrompt).toContain(SAVE_THROUGH_WORKSPACE)
    expect(systemPrompt).not.toContain('Never save, export')
    expect(systemPrompt).toContain(
      'Only create_document, when listed, creates a new unsaved CSV document',
    )
    expect(systemPrompt).not.toContain('temporary COUNTIFS helper cell')
  })
  it('the dock prompt asks for the destructive change before preparing it', async () => {
    const f = fixture()
    const { systemPrompt } = value(await f.surface.inspect({})).manifest
    expect(systemPrompt).toContain('Do not prepare a destructive change')
  })
})
