// SPDX-License-Identifier: Apache-2.0
import { ICommandService, IUniverInstanceService } from '@univerjs/core'
import type { CellFormatPatch } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import type { ChangePlan } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import { afterEach, expect, it } from 'vitest'
import { selectiveFormatTargets } from '../src/renderer/ai/shared-agent-formats'
import { value, workbookFixture } from './shared-agent-fixture'

const fixtures: ReturnType<typeof workbookFixture>[] = []
afterEach(() => fixtures.splice(0).forEach((fixture) => fixture.dispose()))
const plan = (format: CellFormatPatch, range = 'A1'): ChangePlan => ({
  transactionId: 'format-coverage',
  baseRevision: 0,
  cellChanges: [],
  sheetRenames: [],
  structuralChanges: [],
  warnings: [],
  formatChanges: [{ sheetId: 'data', range, format, label: 'Format' }],
})

it.each([null, { pattern: 'solid', fg: '#FF0000' }] satisfies CellFormatPatch['fill'][])(
  'selectively restores simple fill alias %j with manual content and native undo redo',
  async (fill) => {
    const f = workbookFixture()
    fixtures.push(f)
    const sheet = f.workbook.getSheetBySheetId('data')!
    sheet.getRange('A1').setBackground('#112233')
    await f.begin()
    const applied = value(
      await f.execute({
        summary: 'Simple fill',
        operations: [{ op: 'format_range', sheetId: 'data', range: 'A1', format: { fill } }],
      }),
    )
    expect(applied.execution.isError).not.toBe(true)
    expect(applied.receipts[0]?.undo).toBe('selective')
    value(await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }))
    sheet.getRange('A1').setValue('Manual value')
    sheet.getRange('A1').setFontStyle('italic')
    expect(
      value(
        await f.surface.undo({
          ...f.request(),
          expected: f.host.current()!,
          target: { runId: 'run' },
        }),
      ).status,
    ).toBe('undone')
    const restored = () => {
      expect(sheet.getRange('A1').getValue()).toBe('Manual value')
      expect(sheet.getRange('A1').getCellStyleData()).toMatchObject({
        bg: { rgb: '#112233' },
        it: 1,
      })
      expect(f.state.editJournal.cells.get('data')?.get('0:0')?.style).toMatchObject({
        fillColor: '#112233',
        italic: true,
      })
    }
    restored()
    f.runtime.univer.__getInjector().get(IUniverInstanceService).focusUnit('wb')
    expect(await f.runtime.univerAPI.undo()).toBe(true)
    expect(f.state.editJournal.cells.get('data')?.get('0:0')?.style?.fillColor).toBe(
      fill === null ? null : '#FF0000',
    )
    expect(sheet.getRange('A1').getValue()).toBe('Manual value')
    expect(
      await f.runtime.univer
        .__getInjector()
        .get(ICommandService)
        .executeCommand('univer.command.redo'),
    ).toBe(true)
    restored()
  },
)

it('keeps unsupported fill models and existing format capture budgets tail-only', () => {
  for (const format of [
    { fill: { pattern: 'lightGray', fg: '#FF0000' } },
    { fill: { pattern: 'solid', fg: '#FF0000', bg: '#000000' } },
    {
      fill: {
        gradient: {
          stops: [
            { position: 0, color: '#FF0000' },
            { position: 1, color: '#000000' },
          ],
        },
      },
    },
    { border: { type: 'all' } },
  ] satisfies CellFormatPatch[])
    expect(selectiveFormatTargets(plan(format))).toBeNull()
  expect(selectiveFormatTargets(plan({ fill: null }, 'A1:A2000'))).toHaveLength(2000)
  expect(selectiveFormatTargets(plan({ fill: null }, 'A1:A2001'))).toBeNull()
  expect(selectiveFormatTargets(plan({ numberFormat: '0.00' }, 'A1:A2000'))).toHaveLength(2000)
  expect(selectiveFormatTargets(plan({ numberFormat: '0.00' }, 'A1:A2001'))).toBeNull()
  const union = plan({ fill: null }, 'A1:A1001')
  expect(
    selectiveFormatTargets({
      ...union,
      formatChanges: [...union.formatChanges, ...plan({ bold: true }, 'B1:B1000').formatChanges],
    }),
  ).toBeNull()
})
