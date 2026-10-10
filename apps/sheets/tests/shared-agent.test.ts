// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it } from 'vitest'
import { createSheetsAgentSurface } from '../src/renderer/ai/shared-agent'
import { value, workbookFixture } from './shared-agent-fixture'
const fixtures: ReturnType<typeof workbookFixture>[] = []
const fixture = (full = true) => {
  const result = workbookFixture(full)
  fixtures.push(result)
  return result
}
afterEach(() => {
  fixtures.splice(0).forEach((entry) => entry.dispose())
})
const edit = (address: string, v: number) => ({
  summary: `Write ${address}`,
  operations: [{ op: 'set_cell', sheetId: 'data', address, value: v }],
})
describe('shared Sheets agent', () => {
  it('requires a shell-owned session identity', () => {
    expect(() => createSheetsAgentSurface({ sessionId: '' } as never)).toThrow()
  })
  for (const full of [true, false])
    it(`Sheets run undo preserves unrelated manual cells and styles in ${full ? 'full' : 'lazy'} mode`, async () => {
      const f = fixture(full)
      await f.begin()
      const result = value(await f.execute(edit('A1', 7)))
      expect(result.execution.isError).not.toBe(true)
      expect(result.receipts).toHaveLength(1)
      expect(f.state.editJournal.cells.get('data')?.get('0:0')?.value).toBe(7)
      value(await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }))
      const sheet = f.workbook.getSheetBySheetId('data')!
      sheet.getRange('B1').setValue(99)
      sheet.getRange('A1').setValues([[{ s: { bl: 1 } }]])
      const undo = value(
        await f.surface.undo({
          ...f.request(),
          expected: f.host.current()!,
          target: { runId: 'run' },
        }),
      )
      expect(undo.status).toBe('undone')
      expect(sheet.getRange('A1').getValue()).toBe(2)
      expect(sheet.getRange('B1').getValue()).toBe(99)
      expect(sheet.getRange('A1').getCellDatas()[0]?.[0]?.s).toBeTruthy()
      expect(f.state.editJournal.cells.get('data')?.get('0:0')?.value).toBe(2)
    })
  it('Sheets undo rejects overlapping manual edits atomically', async () => {
    const f = fixture()
    await f.begin()
    value(await f.execute(edit('A1', 7)))
    value(await f.execute(edit('B1', 8)))
    value(await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }))
    const sheet = f.workbook.getSheetBySheetId('data')!
    sheet.getRange('A1').setValue(100)
    expect(
      value(
        await f.surface.undo({
          ...f.request(),
          expected: f.host.current()!,
          target: { runId: 'run' },
        }),
      ).status,
    ).toBe('conflict')
    expect(sheet.getRange('B1').getValue()).toBe(8)
  })
})

describe('Sheets session guards', () => {
  it('Sheets invalid DSL leaves model, journal and history unchanged', async () => {
    const f = fixture()
    await f.begin()
    const stamp = f.host.current()
    const result = value(
      await f.execute({
        summary: 'Invalid',
        operations: [{ op: 'set_cell', sheetId: 'missing', address: 'A1', value: 8 }],
      }),
    )
    expect(result.execution.isError).toBe(true)
    expect(result.receipts).toEqual([])
    expect(f.host.current()).toEqual(stamp)
    expect(f.state.editJournal.cells.size).toBe(0)
  })
  it('Sheets replayed operation IDs commit once and keep authoritative receipts', async () => {
    const f = fixture()
    await f.begin()
    const request = {
      ...f.request(),
      runId: 'run',
      operationId: 'dedup',
      expected: f.host.current()!,
      call: { id: 'provider-id', name: 'propose_operations', input: edit('A1', 12) },
    }
    const [first, replay] = await Promise.all([
      f.surface.execute(request),
      f.surface.execute({ ...request, requestId: 'retry' }),
    ])
    expect(value(first)).toEqual(value(replay))
    expect(value(first).receipts).toHaveLength(1)
    expect(value(await f.surface.queryRun({ ...f.request(), runId: 'run' })).receipts).toHaveLength(
      1,
    )
    expect(
      await f.surface.execute({
        ...request,
        requestId: 'malformed-retry',
        call: { ...request.call, input: edit('A1', 22) },
      }),
    ).toMatchObject({ ok: false, code: 'invalid' })
  })
  for (const action of ['cancel', 'revoke', 'dispose', 'readonly', 'replace', 'manual'] as const)
    it(`Sheets queued mutation rejects ${action}`, async () => {
      const f = fixture()
      await f.begin()
      const pending = f.execute(edit('A1', 9))
      let control: Promise<unknown> | undefined
      if (action === 'cancel')
        control = f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'canceled' })
      if (action === 'revoke') control = f.surface.setAccess({ generation: 2, available: false })
      if (action === 'dispose') f.surface.dispose()
      if (action === 'readonly') f.setEditable(false)
      if (action === 'replace')
        f.refs.lazyWorkbookRef.current = {
          ...f.state,
          editJournal: structuredClone(f.state.editJournal),
        }
      if (action === 'manual') f.workbook.getSheetBySheetId('data')!.getRange('B2').setValue(42)
      const result = await pending
      expect(result.ok).toBe(false)
      expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()).toBe(2)
      await control
    })
  it('Sheets old captured selection cannot target a changed workbook', async () => {
    const f = fixture()
    const captured = value(f.surface.captureSelection())
    f.workbook.getSheetBySheetId('data')!.getRange('A2').setValue(1)
    expect(
      await f.surface.inspect({ ...f.request(), selectionId: captured.selectionId }),
    ).toMatchObject({ ok: false, code: 'stale' })
  })
  it('Sheets source replacement expires old undo receipts', async () => {
    const f = fixture()
    await f.begin()
    value(await f.execute(edit('A1', 7)))
    value(await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }))
    f.refs.lazyWorkbookRef.current = {
      ...f.state,
      editJournal: structuredClone(f.state.editJournal),
    }
    expect(
      value(
        await f.surface.undo({
          ...f.request(),
          expected: f.host.current()!,
          target: { runId: 'run' },
        }),
      ).status,
    ).toBe('expired')
  })
  it('Sheets two edits to the same cell undo as one run after provider removal', async () => {
    const f = fixture()
    await f.begin()
    value(await f.execute(edit('A1', 7)))
    value(await f.execute(edit('A1', 8)))
    value(await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }))
    value(await f.surface.setAccess({ generation: 2, available: false }))
    expect(
      value(
        await f.surface.undo({
          ...f.request(),
          expected: f.host.current()!,
          target: { runId: 'run' },
        }),
      ).status,
    ).toBe('undone')
    expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()).toBe(2)
  })
})

describe('Sheets native history receipts', () => {
  it('tail-only row sizing uses the native history and refuses to undo later manual work', async () => {
    const f = fixture()
    await f.begin()
    const result = value(
      await f.execute({
        summary: 'Resize row',
        operations: [{ op: 'set_row_height', sheetId: 'data', row: 1, count: 1, heightPoints: 30 }],
      }),
    )
    expect(result.execution.isError).not.toBe(true)
    expect(result.receipts[0]?.undo).toBe('tail-only')
    value(await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }))
    f.workbook.getSheetBySheetId('data')!.getRange('C2').setValue('Manual')
    expect(
      value(
        await f.surface.undo({
          ...f.request(),
          expected: f.host.current()!,
          target: { runId: 'run' },
        }),
      ).status,
    ).toBe('conflict')
    expect(f.workbook.getSheetBySheetId('data')!.getSheet().getRowHeight(0)).toBe(40)
  })
  it('tail-only row sizing restores the native workbook when history is unchanged', async () => {
    const f = fixture()
    await f.begin()
    const result = value(
      await f.execute({
        summary: 'Resize row',
        operations: [{ op: 'set_row_height', sheetId: 'data', row: 1, count: 1, heightPoints: 30 }],
      }),
    )
    expect(result.receipts).toHaveLength(1)
    value(await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }))
    expect(
      value(
        await f.surface.undo({
          ...f.request(),
          expected: f.host.current()!,
          target: { runId: 'run' },
        }),
      ).status,
    ).toBe('undone')
    expect(f.workbook.getSheetBySheetId('data')!.getSheet().getRowHeight(0)).not.toBe(40)
  })
  it('journal-only protection joins native undo instead of leaving an untracked mutation', async () => {
    const f = fixture()
    await f.begin()
    const result = value(
      await f.execute({
        summary: 'Protect',
        operations: [{ op: 'protect_sheet', sheetId: 'data', protected: true }],
      }),
    )
    expect(result.execution.isError).not.toBe(true)
    expect(result.receipts).toHaveLength(1)
    expect(f.state.editJournal.sheetProtection.get('data')).toBe(true)
    value(await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }))
    expect(
      value(
        await f.surface.undo({
          ...f.request(),
          expected: f.host.current()!,
          target: { runId: 'run' },
        }),
      ).status,
    ).toBe('undone')
    expect(f.state.editJournal.sheetProtection.has('data')).toBe(false)
  })
})

describe('reentrant workbook commit failures', () => {
  for (const mode of ['replace', 'throw'] as const)
    it(`does not clear uncertainty after a listener ${mode} following a committed cell`, async () => {
      const f = fixture()
      await f.begin()
      const { ICommandService } = await import('@univerjs/core')
      const listener = f.runtime.univer
        .__getInjector()
        .get(ICommandService)
        .onCommandExecuted((event, options) => {
          if (event.id !== 'sheet.mutation.set-range-values' || options?.fromFormula) return
          if (mode === 'replace')
            f.refs.lazyWorkbookRef.current = {
              ...f.state,
              editJournal: structuredClone(f.state.editJournal),
            }
          else throw new Error('Post-commit observer failed')
        })
      const result = await f.execute(edit('A1', 8))
      listener.dispose()
      expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()).toBe(8)
      expect(result).toMatchObject({ ok: false, code: 'indeterminate' })
      expect(
        await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'canceled' }),
      ).toMatchObject({ ok: false, code: 'indeterminate' })
      expect(await f.surface.queryRun({ ...f.request(), runId: 'run' })).toMatchObject({
        ok: false,
        code: 'indeterminate',
      })
    })
})

describe('no-op receipts', () => {
  it('does not claim an edit receipt for an unchanged cell', async () => {
    const f = fixture()
    await f.begin()
    const result = value(await f.execute(edit('A1', 2)))
    expect(result.execution.mutated).toBe(false)
    expect(result.receipts).toHaveLength(0)
  })
})

describe('uncertain undo settlement', () => {
  it('replays the same indeterminate undo without applying an inverse twice', async () => {
    const f = fixture()
    await f.begin()
    value(await f.execute(edit('A1', 9)))
    value(await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }))
    const request = { ...f.request(), expected: f.host.current()!, target: { runId: 'run' } }
    const { ICommandService } = await import('@univerjs/core')
    const listener = f.runtime.univer
      .__getInjector()
      .get(ICommandService)
      .onCommandExecuted((event, options) => {
        if (event.id === 'sheet.mutation.set-range-values' && !options?.fromFormula)
          throw new Error('Undo observer failed after mutation')
      })
    expect(await f.surface.undo(request)).toMatchObject({ ok: false, code: 'indeterminate' })
    listener.dispose()
    expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()).toBe(2)
    f.workbook.getSheetBySheetId('data')!.getRange('A1').setValue(88)
    expect(await f.surface.undo(request)).toMatchObject({ ok: false, code: 'indeterminate' })
    expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()).toBe(88)
  })
})

describe('mixed native and selective receipts', () => {
  it('whole-run native undo keeps model and journal in agreement across earlier cell edits', async () => {
    const f = fixture()
    await f.begin()
    value(await f.execute(edit('A1', 9)))
    value(
      await f.execute({
        summary: 'Protect',
        operations: [{ op: 'protect_sheet', sheetId: 'data', protected: true }],
      }),
    )
    value(await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }))
    expect(
      value(
        await f.surface.undo({
          ...f.request(),
          expected: f.host.current()!,
          target: { runId: 'run' },
        }),
      ).status,
    ).toBe('undone')
    expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()).toBe(2)
    expect(f.state.editJournal.cells.get('data')?.get('0:0')?.value).toBe(2)
    expect(f.state.editJournal.sheetProtection.has('data')).toBe(false)
  })
})

describe('partially acknowledged non-cell batches', () => {
  it('retains uncertainty when a later cell mutation throws after an earlier non-cell commit', async () => {
    const f = fixture()
    await f.begin()
    const { ICommandService } = await import('@univerjs/core')
    const listener = f.runtime.univer
      .__getInjector()
      .get(ICommandService)
      .onCommandExecuted((event) => {
        if (event.id === 'sheet.mutation.set-range-values')
          throw new Error('Post-cell observer failed')
      })
    const result = await f.execute({
      summary: 'Protect and edit',
      operations: [
        { op: 'protect_sheet', sheetId: 'data', protected: true },
        { op: 'set_cell', sheetId: 'data', address: 'A1', value: 41 },
      ],
    })
    listener.dispose()
    expect(f.state.editJournal.sheetProtection.get('data')).toBe(true)
    expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()).toBe(41)
    expect(result).toMatchObject({ ok: false, code: 'indeterminate' })
    expect(await f.surface.queryRun({ ...f.request(), runId: 'run' })).toMatchObject({
      ok: false,
      code: 'indeterminate',
    })
  })
})
