// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it } from 'vitest'
import { recordSheetProtection } from '../src/renderer/edit-journal'
import { value, workbookFixture } from './shared-agent-fixture'
const fixtures: ReturnType<typeof workbookFixture>[] = []
const fixture = (full = true) => {
  const f = workbookFixture(full)
  fixtures.push(f)
  return f
}
afterEach(() => fixtures.splice(0).forEach((f) => f.dispose()))
const finish = async (f: ReturnType<typeof fixture>) =>
  value(await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }))
const undo = async (f: ReturnType<typeof fixture>) =>
  value(
    await f.surface.undo({ ...f.request(), expected: f.host.current()!, target: { runId: 'run' } }),
  )
it('selectively undoes a sheet rename while retaining later manual cells and another sheet name', async () => {
  const f = fixture()
  await f.begin()
  const result = value(
    await f.execute({
      summary: 'Rename',
      operations: [{ op: 'rename_sheet', sheetId: 'data', name: 'Input' }],
    }),
  )
  expect(result.receipts[0]?.undo).toBe('selective')
  await finish(f)
  f.workbook.getSheetBySheetId('data')!.getRange('B1').setValue('Manual')
  f.workbook.getSheetBySheetId('total')!.setName('Manual total')
  expect((await undo(f)).status).toBe('undone')
  expect(f.workbook.getSheetBySheetId('data')!.getSheetName()).toBe('Data')
  expect(f.workbook.getSheetBySheetId('total')!.getSheetName()).toBe('Manual total')
  expect(f.workbook.getSheetBySheetId('data')!.getRange('B1').getValue()).toBe('Manual')
  expect(f.state.editJournal.sheets.renamed.get('total')).toBe('Manual total')
  expect(f.state.editJournal.sheets.renamed.has('data')).toBe(false)
})
it('selectively undoes mixed cell, rename and protection receipts without restoring the whole journal', async () => {
  const f = fixture()
  await f.begin()
  value(
    await f.execute({
      summary: 'Edit',
      operations: [{ op: 'set_cell', sheetId: 'data', address: 'A1', value: 9 }],
    }),
  )
  value(
    await f.execute({
      summary: 'Rename',
      operations: [{ op: 'rename_sheet', sheetId: 'data', name: 'Input' }],
    }),
  )
  value(
    await f.execute({
      summary: 'Protect',
      operations: [{ op: 'protect_sheet', sheetId: 'data', protected: true }],
    }),
  )
  await finish(f)
  f.workbook.getSheetBySheetId('data')!.getRange('B1').setValue('Manual')
  recordSheetProtection(f.state.editJournal, 'total', true, false)
  expect((await undo(f)).status).toBe('undone')
  expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()).toBe(2)
  expect(f.workbook.getSheetBySheetId('data')!.getRange('B1').getValue()).toBe('Manual')
  expect(f.workbook.getSheetBySheetId('data')!.getSheetName()).toBe('Data')
  expect(f.state.editJournal.sheetProtection.has('data')).toBe(false)
  expect(f.state.editJournal.sheetProtection.get('total')).toBe(true)
})
it('preflights a changed name and a duplicate original name before undoing other receipt cells', async () => {
  for (const overlap of [true, false]) {
    const f = fixture()
    await f.begin()
    value(
      await f.execute({
        summary: 'Edit and rename',
        operations: [
          { op: 'set_cell', sheetId: 'data', address: 'A1', value: 9 },
          { op: 'rename_sheet', sheetId: 'data', name: 'Input' },
        ],
      }),
    )
    await finish(f)
    if (overlap) f.workbook.getSheetBySheetId('data')!.setName('Manual input')
    else f.workbook.getSheetBySheetId('total')!.setName('Data')
    expect((await undo(f)).status).toBe('conflict')
    expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()).toBe(9)
  }
})

it('selectively undoes owned format fields while retaining manual values and other style fields', async () => {
  const f = fixture()
  const sheet = f.workbook.getSheetBySheetId('data')!
  sheet.getRange('A1').setValues([[{ s: { cl: { rgb: '#112233' } } }]])
  await f.begin()
  const result = value(
    await f.execute({
      summary: 'Format',
      operations: [
        {
          op: 'format_range',
          sheetId: 'data',
          range: 'A1:B1',
          format: { bold: true, fontColor: '#ff0000' },
        },
      ],
    }),
  )
  expect(result.receipts[0]?.undo).toBe('selective')
  await finish(f)
  sheet.getRange('A1').setValues([[{ v: 'Manual value', s: { it: 1 } }]])
  sheet.getRange('C1').setValue('Other manual')
  expect((await undo(f)).status).toBe('undone')
  expect(sheet.getRange('A1').getValue()).toBe('Manual value')
  expect(sheet.getRange('C1').getValue()).toBe('Other manual')
  expect(sheet.getRange('A1').getCellStyleData()).toMatchObject({ it: 1, cl: { rgb: '#112233' } })
  expect(sheet.getRange('A1').getCellStyleData()?.bl).not.toBe(1)
  expect(f.state.editJournal.cells.get('data')?.get('0:0')?.style).toMatchObject({
    fontColor: '#112233',
    italic: true,
  })
  expect(f.state.editJournal.cells.get('data')?.get('0:0')?.style?.bold).toBeUndefined()
})
it('rejects a manual overwrite of an owned format field before undoing any other cells', async () => {
  const f = fixture()
  await f.begin()
  value(
    await f.execute({
      summary: 'Edit and format',
      operations: [
        { op: 'set_cell', sheetId: 'data', address: 'B1', value: 9 },
        { op: 'format_range', sheetId: 'data', range: 'A1', format: { fontColor: '#ff0000' } },
      ],
    }),
  )
  await finish(f)
  f.workbook
    .getSheetBySheetId('data')!
    .getRange('A1')
    .setValues([[{ s: { cl: { rgb: '#00ff00' } } }]])
  expect((await undo(f)).status).toBe('conflict')
  expect(f.workbook.getSheetBySheetId('data')!.getRange('B1').getValue()).toBe(9)
})

it.each([
  { bold: true },
  { italic: true },
  { underline: true },
  { strikethrough: true },
  { fontFamily: 'Arial' },
  { fontSize: 18 },
  { fontColor: '#ff0000' },
  { fillColor: '#ff0000' },
  { horizontalAlign: 'center' },
  { verticalAlign: 'top' },
  { wrapText: true },
  { textRotation: 45 },
  { indent: 2 },
])('restores the original raw style and journal for supported format %j', async (format) => {
  const f = fixture()
  const sheet = f.workbook.getSheetBySheetId('data')!
  const style = () =>
    f.workbook
      .getWorkbook()
      .getStyles()
      .getStyleByCell(sheet.getRange('A1').getCellDatas()[0]![0]!) ?? {}
  const before = structuredClone(style())
  await f.begin()
  const result = value(
    await f.execute({
      summary: 'Format',
      operations: [{ op: 'format_range', sheetId: 'data', range: 'A1', format }],
    }),
  )
  expect(result.execution.isError).not.toBe(true)
  expect(result.receipts[0]?.undo).toBe('selective')
  await finish(f)
  sheet.getRange('B1').setValue('Manual')
  expect((await undo(f)).status).toBe('undone')
  expect(style()).toEqual(before)
  expect(f.state.editJournal.cells.get('data')?.get('0:0')?.style).toBeUndefined()
  expect(sheet.getRange('B1').getValue()).toBe('Manual')
})
it('preflights repeated format fields across a whole run and preserves a later unrelated field', async () => {
  const f = fixture()
  await f.begin()
  for (const color of ['#ff0000', '#00ff00'])
    value(
      await f.execute({
        summary: 'Format',
        operations: [
          { op: 'format_range', sheetId: 'data', range: 'A1', format: { fontColor: color } },
        ],
      }),
    )
  await finish(f)
  f.workbook
    .getSheetBySheetId('data')!
    .getRange('A1')
    .setValues([[{ s: { bl: 1 } }]])
  expect((await undo(f)).status).toBe('undone')
  expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getCellStyleData()?.bl).toBe(1)
  expect(f.state.editJournal.cells.get('data')?.get('0:0')?.style).toEqual({ bold: true })
})

it.each(['same-cell', 'later-cell'] as const)(
  'does not absorb a reentrant manual %s edit into an AI receipt',
  async (mode) => {
    const f = fixture()
    await f.begin()
    const { ICommandService } = await import('@univerjs/core')
    let fired = false
    const listener = f.runtime.univer
      .__getInjector()
      .get(ICommandService)
      .onCommandExecuted((event, options) => {
        if (fired || event.id !== 'sheet.mutation.set-range-values' || options?.fromFormula) return
        fired = true
        f.workbook
          .getSheetBySheetId('data')!
          .getRange(mode === 'same-cell' ? 'A1' : 'B1')
          .setValue(300)
      })
    const result = await f.execute({
      summary: 'Two cells',
      operations: [
        { op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 },
        { op: 'set_cell', sheetId: 'data', address: 'B1', value: 8 },
      ],
    })
    listener.dispose()
    expect(result).toMatchObject({ ok: false, code: 'indeterminate' })
    expect(
      f.workbook
        .getSheetBySheetId('data')!
        .getRange(mode === 'same-cell' ? 'A1' : 'B1')
        .getValue(),
    ).toBe(300)
  },
)

it.each(['same-field', 'later-field'] as const)(
  'preserves a reentrant manual %s format edit before any later AI field command',
  async (mode) => {
    const f = fixture()
    await f.begin()
    const { ICommandService } = await import('@univerjs/core')
    let fired = false
    const listener = f.runtime.univer
      .__getInjector()
      .get(ICommandService)
      .onCommandExecuted((event, options) => {
        if (fired || event.id !== 'sheet.mutation.set-range-values' || options?.fromFormula) return
        fired = true
        f.workbook
          .getSheetBySheetId('data')!
          .getRange('A1')
          .setValues([[{ s: mode === 'same-field' ? { bl: 0 } : { cl: { rgb: '#00ff00' } } }]])
      })
    const result = await f.execute({
      summary: 'Two fields',
      operations: [
        {
          op: 'format_range',
          sheetId: 'data',
          range: 'A1',
          format: { bold: true, fontColor: '#ff0000' },
        },
      ],
    })
    listener.dispose()
    expect(result).toMatchObject({ ok: false, code: 'indeterminate' })
    const style = f.workbook.getSheetBySheetId('data')!.getRange('A1').getCellStyleData()
    expect(mode === 'same-field' ? style?.bl : style?.cl?.rgb).toBe(
      mode === 'same-field' ? 0 : '#00ff00',
    )
  },
)
it('ordinary native undo restores format journal fields without losing unrelated manual values', async () => {
  const f = fixture()
  await f.begin()
  value(
    await f.execute({
      summary: 'Format',
      operations: [
        {
          op: 'format_range',
          sheetId: 'data',
          range: 'A1',
          format: { bold: true, fontColor: '#ff0000' },
        },
      ],
    }),
  )
  await finish(f)
  f.workbook.getSheetBySheetId('data')!.getRange('B1').setValue('Manual')
  expect((await undo(f)).status).toBe('undone')
  const { IUniverInstanceService } = await import('@univerjs/core')
  f.runtime.univer.__getInjector().get(IUniverInstanceService).focusUnit(f.workbook.getId())
  expect(await f.runtime.univerAPI.undo()).toBe(true)
  expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getCellStyleData()?.bl).toBe(1)
  expect(f.state.editJournal.cells.get('data')?.get('0:0')?.style?.bold).toBe(true)
  expect(f.workbook.getSheetBySheetId('data')!.getRange('B1').getValue()).toBe('Manual')
})

it('keeps a reentrant manual edit outside the owned cells out of the selective receipt', async () => {
  const f = fixture()
  await f.begin()
  const { ICommandService } = await import('@univerjs/core')
  let fired = false
  const listener = f.runtime.univer
    .__getInjector()
    .get(ICommandService)
    .onCommandExecuted((event, options) => {
      if (fired || event.id !== 'sheet.mutation.set-range-values' || options?.fromFormula) return
      fired = true
      f.workbook.getSheetBySheetId('data')!.getRange('C1').setValue('Reentrant manual')
    })
  const result = value(
    await f.execute({
      summary: 'One cell',
      operations: [{ op: 'set_cell', sheetId: 'data', address: 'A1', value: 7 }],
    }),
  )
  listener.dispose()
  expect(result.receipts).toHaveLength(1)
  await finish(f)
  expect((await undo(f)).status).toBe('undone')
  expect(f.workbook.getSheetBySheetId('data')!.getRange('A1').getValue()).toBe(2)
  expect(f.workbook.getSheetBySheetId('data')!.getRange('C1').getValue()).toBe('Reentrant manual')
})

it.each([true, false])(
  'whole-run undo preserves manual work when an AI formula references a sheet renamed later in the run (full: %s)',
  async (full) => {
    const f = fixture(full)
    await f.begin()
    value(
      await f.execute({
        summary: 'Formula',
        operations: [{ op: 'set_formula', sheetId: 'total', address: 'B1', formula: '=Data!A1+1' }],
      }),
    )
    value(
      await f.execute({
        summary: 'Rename',
        operations: [{ op: 'rename_sheet', sheetId: 'data', name: 'Input' }],
      }),
    )
    await finish(f)
    f.workbook.getSheetBySheetId('total')!.getRange('C1').setValue('Manual')
    expect((await undo(f)).status).toBe('undone')
    expect(f.workbook.getSheetBySheetId('total')!.getRange('B1').getFormula()).toBe('')
    expect(f.workbook.getSheetBySheetId('total')!.getRange('C1').getValue()).toBe('Manual')
    expect(f.workbook.getSheetBySheetId('data')!.getSheetName()).toBe('Data')
  },
)

it.each([false, true])(
  'retains formula identity and journal edits through combined rename plans (same tool: %s)',
  async (sameTool) => {
    const f = fixture()
    f.workbook.getSheetBySheetId('total')!.getRange('B1').setFormula('=Data!$A$1+2')
    await f.begin()
    value(
      await f.execute({
        summary: 'Formula and rename',
        operations: [
          { op: 'set_formula', sheetId: 'total', address: 'B1', formula: '=Data!$A$1+3' },
          ...(sameTool
            ? [{ op: 'rename_sheet' as const, sheetId: 'data', name: "Owner's data" }]
            : []),
        ],
      }),
    )
    if (!sameTool)
      value(
        await f.execute({
          summary: 'Rename',
          operations: [{ op: 'rename_sheet', sheetId: 'data', name: "Owner's data" }],
        }),
      )
    value(
      await f.execute({
        summary: 'Rename again',
        operations: [{ op: 'rename_sheet', sheetId: 'data', name: 'Final input' }],
      }),
    )
    await finish(f)
    f.workbook.getSheetBySheetId('total')!.getRange('C1').setFormula("='Final input'!A1+100")
    expect((await undo(f)).status).toBe('undone')
    expect(f.workbook.getSheetBySheetId('total')!.getRange('B1').getFormula()).toBe('=Data!$A$1+2')
    expect(f.workbook.getSheetBySheetId('total')!.getRange('C1').getFormula()).toBe('=Data!A1+100')
    expect(f.state.editJournal.cells.get('total')?.get('0:1')?.formula).toBe('=Data!$A$1+2')
    expect(f.state.editJournal.cells.get('total')?.get('0:2')?.formula).toBe('=Data!A1+100')
  },
)

it('restores an earlier formula using a later manual sheet name without adopting manual formula edits', async () => {
  for (const overlap of [false, true]) {
    const f = fixture()
    f.workbook.getSheetBySheetId('total')!.getRange('B1').setFormula('=Data!A1+2')
    await f.begin()
    value(
      await f.execute({
        summary: 'Formula',
        operations: [{ op: 'set_formula', sheetId: 'total', address: 'B1', formula: '=Data!A1+3' }],
      }),
    )
    await finish(f)
    f.workbook.getSheetBySheetId('data')!.setName('Manual input')
    if (overlap)
      f.workbook.getSheetBySheetId('total')!.getRange('B1').setFormula("='Manual input'!A1+99")
    expect((await undo(f)).status).toBe(overlap ? 'conflict' : 'undone')
    const formula = overlap ? "='Manual input'!A1+99" : "='Manual input'!A1+2"
    expect(f.workbook.getSheetBySheetId('total')!.getRange('B1').getFormula()).toBe(formula)
    expect(f.state.editJournal.cells.get('total')?.get('0:1')?.formula).toBe(formula)
    expect(f.workbook.getSheetBySheetId('data')!.getSheetName()).toBe('Manual input')
  }
})

it('rejects a later journal-only formula edit before selectively undoing the grid', async () => {
  const f = fixture()
  await f.begin()
  value(
    await f.execute({
      summary: 'Formula',
      operations: [{ op: 'set_formula', sheetId: 'total', address: 'B1', formula: '=Data!A1+3' }],
    }),
  )
  await finish(f)
  const cells = f.state.editJournal.cells.get('total')!
  cells.set('0:1', { ...cells.get('0:1')!, formula: '=Data!A1+99' })
  expect((await undo(f)).status).toBe('conflict')
  expect(f.workbook.getSheetBySheetId('total')!.getRange('B1').getFormula()).toBe('=Data!A1+3')
  expect(cells.get('0:1')?.formula).toBe('=Data!A1+99')
})
