// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Gradient fills of cells (docs/spec/editors/spreadsheet.md)
import { ObjectMatrix, type IColorStyle } from '@univerjs/core'
import { afterEach, expect, it } from 'vitest'
import { gradientBackground, gradientCss } from '../src/renderer/cell-gradient'
import { CellGradientExtension } from '../src/renderer/cell-gradient-paint'
import { fromNeutralStyle, toNeutralStyle } from '../src/renderer/edit-journal-styles'
import { buildSheetPrintPayload, type PrintWorksheet } from '../src/renderer/print-html'
import { resolveEffectivePageSetup } from '../src/renderer/print-settings'
import { applyFormatPatchToRange, toUniverStyle } from '../src/renderer/univer-sync'
import type { WorkbookCellStyle } from '../src/shared/desktop-api'
import { parityWorkbook } from './parity-workbook'

const gradient = {
  angle: 90,
  stops: [
    { position: 0, color: '#92C4FC' },
    { position: 1, color: '#4B8FD9' },
  ],
}
const fileStyle = { fillColor: '#6EA9EA', fillGradient: gradient } as WorkbookCellStyle

let book: ReturnType<typeof parityWorkbook> | undefined
afterEach(() => {
  book?.dispose()
  book = undefined
})
const styleAt = (address: string) =>
  book!.sheet.getRange(address).getCellStyleData() as Record<string, unknown>

it('a gradient fill prints from its first color to its last', () => {
  book = parityWorkbook({ 0: { 0: { v: 1, s: toUniverStyle(fileStyle) } } })
  const { html } = buildSheetPrintPayload(
    book.sheet as unknown as PrintWorksheet,
    resolveEffectivePageSetup({}, null, null),
    'book',
    'Data',
  )
  expect(html).toContain('background:linear-gradient(180deg,#92C4FC 0%,#4B8FD9 100%)')
  // one from the middle shows its flat color
  expect(gradientCss(gradientBackground({ type: 'path', stops: gradient.stops }))).toBeUndefined()
})

it('a formatted or copied gradient is saved as one, and a color after it replaces it', () => {
  book = parityWorkbook({ 0: { 0: { v: 1, s: toUniverStyle(fileStyle) }, 1: { v: 2 } } })
  expect(toNeutralStyle(styleAt('A1'))?.fill).toEqual({ gradient })
  const range = book.sheet.getRange('B1')
  applyFormatPatchToRange(range, { fill: { gradient } })
  const saved = toNeutralStyle(styleAt('B1'))!
  expect(saved.fill).toEqual({ gradient })
  expect(fromNeutralStyle(saved).bg).toEqual(styleAt('B1').bg)
  range.setBackground('#FF0000')
  const flat = { ...saved, ...toNeutralStyle(styleAt('B1')) }
  expect([flat.fill, flat.fillColor]).toEqual([undefined, '#FF0000'])
})

it('a theme color of a gradient is shown as its color and saved as the theme color', () => {
  const stops = [
    { position: 0, color: { theme: 4, tint: 0.4 } },
    { position: 1, color: { theme: 1 } },
  ]
  book = parityWorkbook({ 0: { 0: { v: 1 } } })
  applyFormatPatchToRange(book.sheet.getRange('A1'), { fill: { gradient: { angle: 0, stops } } })
  const saved = toNeutralStyle(styleAt('A1'))!
  expect(saved.fill).toEqual({ gradient: { angle: 0, stops } })
  expect(toNeutralStyle(fromNeutralStyle(saved))?.fill).toEqual(saved.fill)
  expect(saved.fillColor).toMatch(/^#[0-9A-F]{6}$/)
  expect(gradientCss(styleAt('A1').bg)).toBe(
    `linear-gradient(90deg,${saved.fillColor} 0%,#000000 100%)`,
  )
  // a canvas takes no theme color
  expect(painted(styleAt('A1').bg).slice(1, 3)).toEqual([
    [0, saved.fillColor],
    [1, '#000000'],
  ])
})

/** What the grid's canvas is told for A1:B1, one merged cell with this background. */
function painted(background: unknown) {
  const bg = background as IColorStyle
  const merged = { startRow: 0, startColumn: 0, endRow: 0, endColumn: 1 }
  const calls: unknown[][] = []
  const ctx = {
    save: () => {},
    restore: () => {},
    createLinearGradient: (...line: number[]) => {
      calls.push(line.map((value) => Math.round(value)))
      return { addColorStop: (...stop: unknown[]) => calls.push(stop) }
    },
    fillRect: (...box: number[]) => calls.push(box),
  }
  const skeleton = {
    stylesCache: {
      background: { [bg.rgb!]: new ObjectMatrix({ 0: { 0: bg.rgb } }) },
    },
    worksheet: {
      getComposedCellStyle: () => ({ bg }),
      getSpanModel: () => ({ getMergeDataIndex: (row: number) => (row === 0 ? 0 : -1) }),
      getMergedCellRange: () => [merged],
    },
    getCellWithCoordByIndex: () => ({
      mergeInfo: { startX: 10, endX: 110, startY: 20, endY: 40 },
    }),
  }
  const viewRanges = [{ startRow: 0, startColumn: 0, endRow: 1, endColumn: 1 }]
  type Draw = Parameters<CellGradientExtension['draw']>
  new CellGradientExtension().draw(
    ctx as unknown as Draw[0],
    { scaleX: 1, scaleY: 1 },
    skeleton as unknown as Draw[2],
    undefined,
    { viewRanges } as unknown as Draw[4],
  )
  return calls
}

it('the grid paints a gradient along its angle over the whole of a merged cell', () => {
  expect(painted(gradientBackground(gradient, '#6EA9EA'))).toEqual([
    [60, 20, 60, 40],
    [0, '#92C4FC'],
    [1, '#4B8FD9'],
    [10, 20, 100, 20],
  ])
})
