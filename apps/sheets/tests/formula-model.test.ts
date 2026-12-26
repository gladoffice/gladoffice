// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Random runs of edits on opened workbooks, then a save: every formula and value of the file must
// be where and what an oracle that knows nothing of the app says (docs/spec/editors/spreadsheet.md,
// Moved references). SEEDS and FROM run more of them by hand.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'
import { findWorkbookCells } from '../src/renderer/ai/workbook-search'
import { trickyBook } from './helpers/formula-book'
import {
  apply,
  differences,
  keepsHeaders,
  misread,
  readBook,
  strayLooks,
  type Book,
  type Box,
  type Edit,
} from './helpers/formula-oracle'
import { randomBelow } from './helpers/random-below'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { perform } from './helpers/perform-edit'

afterEach(closeWorkbooks)

const SEEDS = Number(process.env.SEEDS ?? 2)
const FROM = Number(process.env.FROM ?? 0)
const EDITS = 6

const fixture = (name: string) => () =>
  new Uint8Array(readFileSync(path.resolve(__dirname, '../../../fixtures/sheets', name)))
const files: Record<string, () => Uint8Array> = {
  tricky: trickyBook,
  shared: fixture('08-formulas-basic-shared.xlsx'),
  names: fixture('11-cross-sheet-named-ranges.xlsx'),
  arrays: fixture('12-dynamic-arrays-errors.xlsx'),
  tables: () => {
    // the oracle knows nothing of the formulas a row gets in a calculated column
    const parts = unzipSync(fixture('17-tables.xlsx')())
    const table = 'xl/tables/table1.xml'
    const xml = strFromU8(parts[table]!)
    parts[table] = strToU8(xml.replace(/<(calculatedColumnFormula)>.*?<\/\1>/g, ''))
    return zipSync(parts)
  },
}

const lastOf = <T>(items: readonly T[], is: (item: T) => boolean) =>
  items.reduce((last, item, at) => (is(item) ? at : last), -1)

function generator(seed: number) {
  const random = randomBelow(seed)
  const some = (max: number, size: number): [number, number] => {
    const start = random(max)
    return [start, Math.min(max, start + random(size))]
  }
  const next = (book: Book): Edit => {
    const names = [...book.grids.keys()]
    const sheet = names[random(names.length)]!
    const rows = book.grids.get(sheet)!
    const used = (id: number) => book.formulas.has(id) || book.values.has(id)
    const height = Math.max(
      3,
      lastOf(rows, (row) => row.some(used)),
    )
    const width = Math.max(2, ...rows.map((row) => lastOf(row, used)))
    const box = (): Box => {
      const [r0, r1] = some(height, 5)
      const [c0, c1] = some(width, 3)
      return { r0, c0, r1, c1 }
    }
    const axis = random(3) ? 'row' : 'column'
    const [at, end] = some(axis === 'row' ? height : width, 2)
    const count = end - at + 1
    switch (random(10)) {
      case 0:
      case 1:
        return { kind: 'insert', axis, sheet, at, count }
      case 2:
        return { kind: 'delete', axis, sheet, at, count }
      case 3: {
        const [from, to] = some(height, 3)
        const before = random(2) && from > 0 ? random(from) : to + 2 + random(4)
        return { kind: 'reorder', sheet, from, count: to - from + 1, before }
      }
      case 4:
        return { kind: random(2) ? 'insert-cells' : 'delete-cells', axis, sheet, box: box() }
      case 5: {
        const area = box()
        const order = Array.from({ length: area.r1 - area.r0 + 1 }, (_, i) => area.r0 + i)
        for (let i = order.length - 1; i > 0; i--) {
          const j = random(i + 1)
          ;[order[i], order[j]] = [order[j]!, order[i]!]
        }
        return { kind: 'sort', sheet, box: area, rows: order }
      }
      case 6: {
        const [row, column] = [random(height), random(width)]
        const text = random(2) ? String(random(900)) : '=SUM($A2:B4)+C$3*2'
        return { kind: 'type', sheet, row, column, text }
      }
      case 7: {
        const area = box()
        return { kind: 'fill', sheet, box: { ...area, r1: area.r1 + 1 } }
      }
      default: {
        const toSheet = names[random(names.length)]!
        return {
          kind: 'move',
          sheet,
          box: box(),
          toSheet,
          row: random(height + 4),
          column: random(width + 3),
        }
      }
    }
  }
  return { random, next }
}

/** Excel refuses an edit that cuts an array formula of several cells; so the runs have none. */
function cutsArray(book: Book, edit: Edit): boolean {
  if (edit.kind === 'rename') return false
  return [...book.formulas].some(([id, { array }]) => {
    if (!array || (array[0] === 1 && array[1] === 1)) return false
    for (const [sheet, rows] of book.grids)
      for (const [r0, row] of rows.entries()) {
        const c0 = row.indexOf(id)
        if (c0 < 0) continue
        const own = { r0, c0, r1: r0 + array[0] - 1, c1: c0 + array[1] - 1 }
        const meets = (b: Box) =>
          b.r0 <= own.r1 && b.r1 >= own.r0 && b.c0 <= own.c1 && b.c1 >= own.c0
        const holds = (b: Box) =>
          b.r0 <= own.r0 && b.r1 >= own.r1 && b.c0 <= own.c0 && b.c1 >= own.c1
        const lands =
          edit.kind === 'move' ? edit.toSheet : edit.kind === 'paste' ? edit.sheet : undefined
        if ((edit.kind === 'move' || edit.kind === 'paste') && lands === sheet) {
          const { r0: top, c0: left, r1: low, c1: right } = edit.box
          const to = {
            r0: edit.row,
            c0: edit.column,
            r1: edit.row + low - top,
            c1: edit.column + right - left,
          }
          if (meets(to)) return true
        }
        if (edit.sheet !== sheet || edit.kind === 'paste') continue
        if (edit.kind === 'move') return meets(edit.box) && !holds(edit.box)
        if (edit.kind === 'type')
          return meets({ r0: edit.row, r1: edit.row, c0: edit.column, c1: edit.column })
        if (edit.kind === 'fill' || edit.kind === 'sort') return meets(edit.box)
        // anything that moves lines or cells: only when it begins and ends outside
        const [from, to] =
          edit.kind === 'reorder'
            ? [Math.min(edit.from, edit.before), Math.max(edit.from + edit.count, edit.before)]
            : 'at' in edit
              ? [edit.at, edit.at + edit.count - 1]
              : [0, 0]
        if ('box' in edit)
          return edit.axis === 'row'
            ? edit.box.c0 <= own.c1 && edit.box.c1 >= own.c0
            : edit.box.r0 <= own.r1 && edit.box.r1 >= own.r0
        const [first, final] =
          'axis' in edit && edit.axis === 'column' ? [own.c0, own.c1] : [own.r0, own.r1]
        return from <= final && to >= first
      }
    return false
  })
}

describe('a run of edits saves every formula and value where it belongs', () => {
  for (const [name, bytes] of Object.entries(files))
    for (let seed = FROM + 1; seed <= FROM + SEEDS; seed++)
      it(`${name}, run ${seed}`, async () => {
        const b = await liveWorkbook(bytes(), `${name}.xlsx`)
        const { random, next } = generator(seed)
        const past = [readBook(bytes())]
        const undone: Book[] = []
        const log: string[] = []
        while (log.length < EDITS) {
          const book = past.at(-1)!
          if (random(6) === 0 && past.length > 1) {
            expect(await b.run('univer.command.undo')).toBe(true)
            undone.push(past.pop()!)
            log.push('undo')
            continue
          }
          if (random(4) === 0 && undone.length > 0) {
            expect(await b.run('univer.command.redo')).toBe(true)
            past.push(undone.pop()!)
            log.push('redo')
            continue
          }
          const edit = next(book)
          const then = apply(book, edit)
          if (cutsArray(book, edit) || !keepsHeaders(book, then)) continue
          const said = b.messages.length
          if (!(await perform(b, edit)) || b.messages.length > said) {
            log.push(`refused ${edit.kind} ${b.messages.slice(said).join(' ')}`)
            continue
          }
          past.push(then)
          undone.length = 0
          log.push(JSON.stringify(edit))
        }
        await b.settle()
        const [shown, read] = [b.formulasShown(), await b.formulasRead()]
        const saved = readBook(await b.save())
        expect(differences(past.at(-1)!, saved), log.join('\n')).toEqual([])
        expect(misread(saved, shown), 'on screen ' + log.join('\n')).toEqual([])
        expect(misread(saved, read), 'read again ' + log.join('\n')).toEqual([])
      }, 60_000)
})

it('edits in a striped table give no cell a style the file did not', async () => {
  const bytes = files.tables!()
  const b = await liveWorkbook(bytes, 'tables.xlsx')
  const said = b.messages.length
  // the stripes are drawn as the cells' own style, and must not be taken for it
  expect(b.sheet('Sales').getRange('A2').getCellStyleData()?.bg?.rgb).toBeTruthy()
  const sorted = { r0: 1, c0: 0, r1: 5, c1: 7 }
  const moved = { r0: 6, c0: 0, r1: 8, c1: 3 }
  const edits: Edit[] = [
    { kind: 'sort', sheet: 'Sales', box: sorted, rows: [3, 1, 5, 2, 4] },
    { kind: 'move', sheet: 'Sales', box: moved, toSheet: 'Sales', row: 30, column: 1 },
    // from a row with a stripe to one without
    { kind: 'fill', sheet: 'Sales', box: { r0: 11, c0: 0, r1: 12, c1: 3 } },
    { kind: 'paste', sheet: 'Sales', box: { r0: 13, c0: 0, r1: 13, c1: 3 }, row: 40, column: 0 },
  ]
  for (const edit of edits) expect(await perform(b, edit)).toBe(true)
  expect(b.messages.slice(said)).toEqual([])
  await b.settle()
  const saved = readBook(await b.save())
  const expected = edits.reduce((book, edit) => apply(book, edit), readBook(bytes))
  expect(strayLooks(expected, saved)).toEqual([])
}, 60_000)

it('a block taken to a sheet made since the file was opened is found there', async () => {
  const b = await liveWorkbook(trickyBook())
  expect(await b.run('sheet.command.insert-sheet', { sheet: { name: 'New' } })).toBe(true)
  const box = { r0: 3, c0: 0, r1: 6, c1: 4 }
  const move: Edit = { kind: 'move', sheet: 'Ledger', box, toSheet: 'New', row: 10, column: 1 }
  expect(await perform(b, move)).toBe(true)
  const ctx = { univerRef: { current: b.runtime }, lazyWorkbookRef: { current: b.state() } }
  const search = { query: '^=?d$|TaxRate', regex: true, lookIn: 'both', maxResults: 9 } as const
  const { matches } = await findWorkbookCells(ctx as never, { ...search, errorsOnly: false })
  expect(matches.filter(({ sheetName }) => sheetName === 'New')).toMatchObject([
    { address: 'B11', value: 'd' },
    { address: 'D11', formula: '=C11*TaxRate' },
    { address: 'D12', formula: '=C12*TaxRate' },
  ])
  const saved = readBook(await b.save())
  expect(misread(saved, await b.formulasRead())).toEqual([])
}, 60_000)
