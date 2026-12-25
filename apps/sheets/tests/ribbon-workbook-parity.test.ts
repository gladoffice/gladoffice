// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { beginUndoBatch } from '../src/renderer/undo-batch'
import { handleRibbonCommand } from '../src/renderer/ribbon-actions'
import { parityWorkbook } from './parity-workbook'

const books: ReturnType<typeof parityWorkbook>[] = []
function boot(...args: Parameters<typeof parityWorkbook>) {
  const book = parityWorkbook(...args)
  books.push(book)
  return book
}
afterEach(() => {
  for (const book of books.splice(0)) book.dispose()
})

describe('Text to Columns workbook parity', () => {
  it.each([
    [2, ','],
    [4, ';'],
    [8, ' '],
    [1, '\t'],
  ] as const)('splits delimiter %s, persists and undoes once', async (delimiter, separator) => {
    const b = boot({
      0: { 0: { v: 'outside' }, 1: { v: `one${separator}two${separator}3` } },
      1: { 1: { v: `four${separator}five${separator}6` } },
    })
    b.select('B1:B2')
    handleRibbonCommand(b.ribbon, `text-to-columns:${delimiter}`)
    await vi.waitFor(() =>
      expect(b.sheet.getRange('B1:D2').getValues()).toEqual([
        ['one', 'two', 3],
        ['four', 'five', 6],
      ]),
    )
    const saved = await b.save()
    expect(saved.cells.A1?.value).toBe('outside')
    expect(saved.cells.B1?.value).toBe('one')
    expect(saved.cells.C2?.value).toBe('five')
    expect(saved.cells.D2?.value).toBe(6)
    await b.univerAPI.undo()
    expect(b.sheet.getRange('B1:D2').getValues()).toEqual([
      [`one${separator}two${separator}3`, null, null],
      [`four${separator}five${separator}6`, null, null],
    ])
  })

  it('keeps the cell right of the fields, also in the saved workbook', async () => {
    const b = boot({ 0: { 0: { v: 'one,two' }, 2: { v: 'KEEP C' } } })
    b.select('A1')
    handleRibbonCommand(b.ribbon, 'text-to-columns:2')
    await vi.waitFor(() => expect(b.sheet.getRange('A1:B1').getValues()).toEqual([['one', 'two']]))
    expect(b.sheet.getRange('C1').getValue()).toBe('KEEP C')
    const saved = await b.save()
    expect(saved.cells.C1?.value).toBe('KEEP C')
  })

  it('splits a selection below the first row, also in the saved workbook', async () => {
    const b = boot({ 9: { 0: { v: 'one,two' } } })
    b.select('A10')
    handleRibbonCommand(b.ribbon, 'text-to-columns:2')
    await vi.waitFor(() =>
      expect(b.sheet.getRange('A10:B10').getValues()).toEqual([['one', 'two']]),
    )
    const saved = await b.save()
    expect([saved.cells.A10?.value, saved.cells.B10?.value]).toEqual(['one', 'two'])
  })

  it('rejects a multi-column selection without changing cells', () => {
    const b = boot({ 0: { 0: { v: 'one,two' }, 1: { v: 'keep' } } })
    b.select('A1:B1')
    handleRibbonCommand(b.ribbon, 'text-to-columns:2')
    expect(b.sheet.getRange('A1:C1').getValues()).toEqual([['one,two', 'keep', null]])
    expect(b.messages).toHaveLength(1)
  })
})

const PRESETS = [
  ['good', '#C6EFCE', '#006100'],
  ['bad', '#FFC7CE', '#9C0006'],
  ['neutral', '#FFEB9C', '#9C6500'],
  ['input', '#FFCC99', '#3F3F76', false, undefined, 'all', '#7F7F7F'],
  ['output', '#F2F2F2', '#3F3F3F', true, undefined, 'all', '#3F3F3F'],
  ['calculation', '#F2F2F2', '#FA7D00', true, undefined, 'all', '#7F7F7F'],
  ['warning-text', undefined, '#FF0000'],
  ['title', undefined, '#44546A', true, 18],
  ['heading-1', undefined, '#44546A', true, 15, 'bottom', '#4472C4'],
  ['heading-2', undefined, '#44546A', true, 13, 'bottom', '#8EA9DB'],
  ['total', undefined, undefined, true, undefined, 'top', '#4472C4'],
  ['accent1-20', '#DDEBF7'],
  ['accent1-40', '#BDD7EE'],
  ['accent1', '#4472C4', '#FFFFFF'],
] as const

describe('Cell Styles workbook parity', () => {
  it.each(
    PRESETS.map(([id, fill, color, bold, size, border, borderColor]) => ({
      id,
      fill,
      color,
      bold,
      size,
      border,
      borderColor,
    })),
  )(
    'applies and persists $id without changing values and undoes once',
    async ({ id, fill, color, bold, size, border, borderColor }) => {
      const b = boot({
        0: { 0: { v: 42 }, 1: { v: 'neighbor', s: { it: 1 } } },
        1: { 0: { v: 'text' } },
      })
      b.select('A1:A2')
      const before = b.sheet.getRange('A1').getCellStyleData()
      handleRibbonCommand(b.ribbon, `cell-style:${id}`)
      for (const address of ['A1', 'A2']) {
        const style = b.sheet.getRange(address).getCellStyleData()!
        if (fill) expect(style.bg).toEqual({ rgb: fill })
        if (color) expect(style.cl).toEqual({ rgb: color })
        if (bold) expect(style.bl).toBe(1)
        if (size) expect(style.fs).toBe(size)
        if (
          border &&
          (border === 'all' ||
            (border === 'top' && address === 'A1') ||
            (border === 'bottom' && address === 'A2'))
        ) {
          for (const edge of border === 'all'
            ? (['t', 'b', 'l', 'r'] as const)
            : border === 'top'
              ? (['t'] as const)
              : (['b'] as const)) {
            expect(style.bd?.[edge]).toEqual({ s: 1, cl: { rgb: borderColor } })
          }
        }
      }
      expect(b.sheet.getRange('B1').getCellStyleData()?.it).toBe(1)
      const saved = await b.save()
      expect(saved.cells.A1?.value).toBe(42)
      expect(saved.cells.A2?.value).toBe('text')
      expect(saved.cells.B1?.value).toBe('neighbor')
      // Resolve the saved cell's own xf and referenced resources, not a color
      // merely present somewhere in the stylesheet.
      const sheetDoc = new DOMParser().parseFromString(saved.sheetXml, 'application/xml')
      const styleDoc = new DOMParser().parseFromString(saved.stylesXml, 'application/xml')
      const index = Number(
        sheetDoc.querySelector(border === 'bottom' ? 'c[r="A2"]' : 'c[r="A1"]')!.getAttribute('s'),
      )
      const xf = styleDoc.querySelector('cellXfs')!.children[index]!
      const font = styleDoc.querySelector('fonts')!.children[Number(xf.getAttribute('fontId'))]!
      const savedFill =
        styleDoc.querySelector('fills')!.children[Number(xf.getAttribute('fillId'))]!
      const savedBorder =
        styleDoc.querySelector('borders')!.children[Number(xf.getAttribute('borderId'))]!
      if (fill)
        expect(savedFill.querySelector('fgColor')?.getAttribute('rgb')).toBe(`FF${fill.slice(1)}`)
      if (color)
        expect(font.querySelector('color')?.getAttribute('rgb')).toBe(`FF${color.slice(1)}`)
      if (bold) expect(font.querySelector('b')).not.toBeNull()
      if (size) expect(font.querySelector('sz')?.getAttribute('val')).toBe(String(size))
      if (border) {
        for (const edge of border === 'all' ? ['top', 'bottom', 'left', 'right'] : [border]) {
          expect(savedBorder.querySelector(edge)?.getAttribute('style')).toBe('thin')
          expect(savedBorder.querySelector(`${edge} color`)?.getAttribute('rgb')).toBe(
            `FF${borderColor!.slice(1)}`,
          )
        }
      }
      await b.univerAPI.undo()
      expect(b.sheet.getRange('A1').getCellStyleData()).toEqual(before)
      expect(b.sheet.getRange('A1:A2').getValues()).toEqual([[42], ['text']])
    },
  )
})

describe('Merge workbook parity', () => {
  it.each(['center', 'across', 'cells', 'unmerge'])(
    'applies and persists merge %s and undoes once',
    async (mode) => {
      const b = boot({
        1: { 1: { v: 'anchor' } },
        2: { 1: { v: mode === 'across' ? 'second' : null } },
      })
      b.select('B2:C3')
      if (mode === 'unmerge') b.sheet.getRange('B2:C3').merge()
      const before = b.workbook.save().sheets['sheet-1']!.mergeData ?? []
      handleRibbonCommand(b.ribbon, `merge:${mode}`)
      const expected =
        mode === 'unmerge'
          ? []
          : mode === 'across'
            ? [
                { startRow: 1, endRow: 1, startColumn: 1, endColumn: 2 },
                { startRow: 2, endRow: 2, startColumn: 1, endColumn: 2 },
              ]
            : [{ startRow: 1, endRow: 2, startColumn: 1, endColumn: 2 }]
      expect(
        (b.workbook.save().sheets['sheet-1']!.mergeData ?? []).map(
          ({ startRow, endRow, startColumn, endColumn }) => ({
            startRow,
            endRow,
            startColumn,
            endColumn,
          }),
        ),
      ).toEqual(expected)
      if (mode === 'center') expect(b.sheet.getRange('B2').getCellStyleData()?.ht).toBe(2)
      const saved = await b.save()
      const refs = [
        ...new DOMParser()
          .parseFromString(saved.sheetXml, 'application/xml')
          .querySelectorAll('mergeCell'),
      ].map((cell) => cell.getAttribute('ref'))
      expect(refs).toEqual(
        mode === 'unmerge' ? [] : mode === 'across' ? ['B2:C2', 'B3:C3'] : ['B2:C3'],
      )
      expect(saved.cells.B2?.value).toBe('anchor')
      if (mode === 'across') expect(saved.cells.B3?.value).toBe('second')
      await b.univerAPI.undo()
      expect(b.workbook.save().sheets['sheet-1']!.mergeData ?? []).toEqual(before)
    },
  )
})

describe('Formatting history preserves formulas', () => {
  it.each(['cell-style:good', 'merge:center'])(
    '%s retains formula contents after Undo and Redo',
    async (command) => {
      const b = boot({ 0: { 0: { f: '=1+2' } } }, true)
      await vi.waitFor(() => expect(b.sheet.getRange('A1').getValue()).toBe(3))
      b.select('A1:B1')
      handleRibbonCommand(b.ribbon, command)
      expect(b.sheet.getRange('A1').getFormula()).toBe('=1+2')
      await b.univerAPI.undo()
      expect(b.sheet.getRange('A1').getFormula()).toBe('=1+2')
      await b.univerAPI.redo()
      expect(b.sheet.getRange('A1').getFormula()).toBe('=1+2')
      await vi.waitFor(() => expect(b.sheet.getRange('A1').getValue()).toBe(3))
      expect((await b.save()).cells.A1?.formula).toBe('=1+2')
    },
  )
})

describe('User-action batches inside an open undo batch', () => {
  it.each(['cell-style:good', 'merge:center', 'font-size:14'])(
    '%s applies without throwing while an AI batch is open',
    (command) => {
      const b = boot({ 0: { 0: { v: 1 } } })
      b.select('A1:B1')
      const outer = beginUndoBatch(b.runtime)
      try {
        outer.own(() => expect(() => handleRibbonCommand(b.ribbon, command)).not.toThrow())
      } finally {
        outer.settle()
      }
      const style = b.sheet.getRange('A1').getCellStyleData()
      if (command === 'cell-style:good') expect(style?.bg).toEqual({ rgb: '#C6EFCE' })
      if (command === 'merge:center') expect(style?.ht).toBe(2)
      if (command === 'font-size:14') expect(style?.fs).toBe(14)
    },
  )
})

describe('GladOffice fonts in xlsx (docs/spec/fonts.md, Sheets)', () => {
  it('saves a picked GladOffice font by its name', async () => {
    const b = boot({ 0: { 0: { v: 'Total' } } })
    b.select('A1')
    handleRibbonCommand(b.ribbon, 'font-family:Pacifico')
    expect(b.sheet.getRange('A1').getCellStyleData()?.ff).toBe('Pacifico')
    const saved = await b.save()
    const sheetDoc = new DOMParser().parseFromString(saved.sheetXml, 'application/xml')
    const styleDoc = new DOMParser().parseFromString(saved.stylesXml, 'application/xml')
    const xf =
      styleDoc.querySelector('cellXfs')!.children[
        Number(sheetDoc.querySelector('c[r="A1"]')!.getAttribute('s'))
      ]!
    const font = styleDoc.querySelector('fonts')!.children[Number(xf.getAttribute('fontId'))]!
    expect(font.querySelector('name')?.getAttribute('val')).toBe('Pacifico')
  })
})
