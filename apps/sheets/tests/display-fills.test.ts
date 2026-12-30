// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Fills that are no cell's own: a table's and a conditional format's
// (docs/spec/editors/spreadsheet-screen.md, Fills of tables and rules).
import { InterceptorEffectEnum, type IStyleData } from '@univerjs/core'
import {
  INTERCEPTOR_POINT,
  RangeThemeStyle,
  SheetInterceptorService,
  SheetRangeThemeModel,
} from '@univerjs/sheets'
import { afterEach, expect, it } from 'vitest'
import { toUniverStyle } from '../src/renderer/univer-sync'
import type { WorkbookCellStyle } from '../src/shared/desktop-api'
import { parityWorkbook } from './parity-workbook'

const ends: (() => void)[] = []
afterEach(() => ends.splice(0).forEach((end) => end()))

const HEADER = { bg: { rgb: '#4472C4' }, cl: { rgb: '#FFFFFF' } }

function book(styles: IStyleData[]) {
  const parity = parityWorkbook(
    Object.fromEntries(styles.map((s, row) => [row, { 0: { v: `r${row}`, s } }])),
  )
  ends.push(parity.dispose)
  return { ...parity, injector: parity.univer.__getInjector(), grid: parity.sheet.getSheet() }
}

it('a table made in an opened file shows its style, except over a fill or font colour of the cell', () => {
  const loaded = (style: Partial<WorkbookCellStyle>) => toUniverStyle(style as WorkbookCellStyle)
  const plain = loaded({ fontColor: '#000000' })
  const { injector, grid, workbook } = book([
    plain,
    loaded({ fontColor: '#FF0000' }),
    loaded({ fillColor: '#FFFF00', fontColor: '#000000' }),
    plain,
  ])
  const themes = injector.get(SheetRangeThemeModel)
  themes.registerDefaultRangeTheme(new RangeThemeStyle('blue', { headerRowStyle: HEADER }))
  for (const row of [0, 1, 2])
    themes.registerRangeThemeRule('blue', {
      unitId: workbook.getId(),
      subUnitId: 'sheet-1',
      range: { startRow: row, endRow: row, startColumn: 0, endColumn: 0 },
    })
  const shown = (row: number) => {
    const { bg, cl } = grid.getComposedCellStyle(row, 0)
    return [bg?.rgb, cl?.rgb]
  }
  expect(shown(0)).toEqual(['#4472C4', '#FFFFFF'])
  expect(shown(1)).toEqual(['#4472C4', '#FF0000'])
  expect(shown(2)).toEqual(['#FFFF00', '#000000'])
  expect(shown(3)).toEqual(['', '#000000'])
  // the cell itself keeps "no fill", which is what a save and a copy read
  expect(grid.getStyleDataByHash(grid.getCellRaw(0, 0)!.s as string)?.bg?.rgb ?? '').toBe('')
})

it('an inserted row or column takes the format of its neighbour, not the colour a rule shows', async () => {
  const { injector, grid, select, univerAPI } = book([{ bl: 1 }, {}])
  ends.push(
    injector.get(SheetInterceptorService).intercept(INTERCEPTOR_POINT.CELL_CONTENT, {
      effect: InterceptorEffectEnum.Style,
      priority: 1,
      handler: (cell, at, next) =>
        next(
          at.row === 0 && at.col === 0 ? { ...cell, s: { bl: 1, bg: { rgb: '#0000FF' } } } : cell,
        ),
    }).dispose,
  )
  const own = (row: number, column: number) => {
    const s = grid.getCellRaw(row, column)?.s
    return typeof s === 'string' ? grid.getStyleDataByHash(s) : s
  }
  select('A1')
  await univerAPI.executeCommand('sheet.command.insert-row-after')
  expect(own(1, 0)).toEqual({ bl: 1 })
  select('A1')
  await univerAPI.executeCommand('sheet.command.insert-col-after')
  expect(own(0, 1)).toEqual({ bl: 1 })
})
