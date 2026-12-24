// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Random runs of edits on opened workbooks, then a save: every formula and value of the file must
// be where and what an oracle that knows nothing of the app says (docs/spec/editors/spreadsheet.md,
// Moved references). SEEDS and FROM run more of them by hand.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { Dimension, Direction, RANGE_TYPE } from '@univerjs/core'
import { afterEach, describe, expect, it } from 'vitest'
import { trickyBook } from './helpers/formula-book'
import {
  apply,
  differences,
  readBook,
  strayLooks,
  type Book,
  type Box,
  type Edit,
} from './helpers/formula-oracle'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'
import { sheetClipboard } from './helpers/sheet-clipboard'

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
  tables: fixture('17-tables.xlsx'),
}

type Live = Awaited<ReturnType<typeof liveWorkbook>>
const range = (box: Box) => ({
  startRow: box.r0,
  endRow: box.r1,
  startColumn: box.c0,
  endColumn: box.c1,
})

/** The edit as the user gives it; false when the app refuses it. */
async function perform(b: Live, edit: Edit): Promise<boolean> {
  const sheet = b.sheet(edit.sheet)
  const at = b.at(edit.sheet)
  b.runtime.univerAPI.getActiveWorkbook()!.setActiveSheet(sheet)
  const lines = (from: number, count: number, axis: 'row' | 'column') => {
    const bounds = sheet.getSheet()
    return axis === 'row'
      ? {
          startRow: from,
          endRow: from + count - 1,
          startColumn: 0,
          endColumn: bounds.getColumnCount() - 1,
          rangeType: RANGE_TYPE.ROW,
        }
      : {
          startRow: 0,
          endRow: bounds.getRowCount() - 1,
          startColumn: from,
          endColumn: from + count - 1,
          rangeType: RANGE_TYPE.COLUMN,
        }
  }
  switch (edit.kind) {
    case 'insert':
      return b.run(`sheet.command.insert-${edit.axis === 'row' ? 'row' : 'col'}`, {
        ...at,
        range: lines(edit.at, edit.count, edit.axis),
        direction: edit.axis === 'row' ? Direction.UP : Direction.LEFT,
      })
    case 'delete':
      return b.run(`sheet.command.remove-${edit.axis === 'row' ? 'row' : 'col'}`, {
        range: lines(edit.at, edit.count, edit.axis),
      })
    case 'reorder': {
      const taken = lines(edit.from, edit.count, 'row')
      sheet.getRange(edit.from, 0, edit.count, taken.endColumn + 1).activate()
      return b.run('sheet.command.move-rows', {
        ...at,
        range: taken,
        fromRange: lines(edit.from, 1, 'row'),
        toRange: lines(edit.before, 1, 'row'),
      })
    }
    case 'insert-cells':
    case 'delete-cells': {
      const down = edit.axis === 'row' ? Dimension.ROWS : Dimension.COLUMNS
      const { r0, c0, r1, c1 } = edit.box
      const cells = sheet.getRange(r0, c0, r1 - r0 + 1, c1 - c0 + 1)
      if (edit.kind === 'insert-cells') cells.insertCells(down)
      else cells.deleteCells(down)
      return true
    }
    case 'move': {
      const { r0, c0, r1, c1 } = edit.box
      const to = {
        r0: edit.row,
        c0: edit.column,
        r1: edit.row + r1 - r0,
        c1: edit.column + c1 - c0,
      }
      return b.run('sheet.command.move-range', {
        fromUnitId: at.unitId,
        fromSubUnitId: at.subUnitId,
        fromRange: range(edit.box),
        toUnitId: at.unitId,
        toSubUnitId: b.at(edit.toSheet).subUnitId,
        toRange: range(to),
      })
    }
    case 'sort':
      return b.run('sheet.command.reorder-range', {
        ...at,
        range: range(edit.box),
        order: Object.fromEntries(edit.rows.map((from, i) => [edit.box.r0 + i, from])),
      })
    case 'type':
      return b.run('sheet.command.set-range-values', {
        ...at,
        range: range({ r0: edit.row, r1: edit.row, c0: edit.column, c1: edit.column }),
        value: edit.text.startsWith('=')
          ? { f: edit.text, v: null, p: null }
          : { v: edit.text, f: null, si: null, p: null },
      })
    case 'fill': {
      const { r0, c0, r1, c1 } = edit.box
      sheet.getRange(r0, c0, r1 - r0 + 1, c1 - c0 + 1).activate()
      return b.run('sheet.command.copy-down')
    }
    case 'paste': {
      const { r0, c0, r1, c1 } = edit.box
      const clipboard = sheetClipboard(b.runtime.univer.__getInjector(), () => sheet.getSheet())
      sheet.getRange(r0, c0, r1 - r0 + 1, c1 - c0 + 1).activate()
      await clipboard.copy!()
      sheet.getRange(edit.row, edit.column).activate()
      const cache = clipboard.copyContentCache!() as { getLastCopyId(): string }
      return Boolean(await clipboard.pasteByCopyId!(cache.getLastCopyId()))
    }
    case 'rename':
      return b.run('sheet.command.set-worksheet-name', { ...at, name: edit.to })
  }
}

const lastOf = <T>(items: readonly T[], is: (item: T) => boolean) =>
  items.reduce((last, item, at) => (is(item) ? at : last), -1)

function generator(seed: number) {
  let state = seed * 7919 + 1
  const random = (below: number) => {
    state = (state * 48271) % 2147483647
    return state % below
  }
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
          if (cutsArray(book, edit)) continue
          const said = b.messages.length
          if (!(await perform(b, edit)) || b.messages.length > said) {
            log.push(`refused ${edit.kind} ${b.messages.slice(said).join(' ')}`)
            continue
          }
          past.push(apply(book, edit))
          undone.length = 0
          log.push(JSON.stringify(edit))
        }
        await b.settle()
        const saved = readBook(await b.save())
        expect(differences(past.at(-1)!, saved), log.join('\n')).toEqual([])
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
