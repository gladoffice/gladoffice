// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  cellMover,
  moveFormula,
  moveLocation,
  moveRange,
  moveRanges,
  moveRule,
  offsetFormula,
  offsetSharedFormula,
  type Area,
  type Move,
} from '../src/glad/move-references'
import { columnLabel } from '../src/domain/cell-address'

const S = 'Data'
const lines =
  (kind: 'insert' | 'delete') =>
  (at: number, count = 1) =>
    ({ kind, axis: 'row', sheet: S, at: at - 1, count }) satisfies Move
const insertRows = lines('insert')
const deleteRows = lines('delete')
const area = (startRow: number, endRow: number, startColumn: number, endColumn: number): Area => ({
  startRow: startRow - 1,
  endRow: endRow - 1,
  startColumn,
  endColumn,
})
const block = (from: Area, toRow: number, toColumn: number, toSheet = S): Move => ({
  kind: 'block',
  sheet: S,
  from,
  toSheet,
  toRow: toRow - 1,
  toColumn,
})
const rows = (from: number, count: number, before: number): Move => ({
  kind: 'reorder',
  axis: 'row',
  sheet: S,
  from: from - 1,
  count,
  before: before - 1,
})
const on = (formula: string, move: Move, home = S) => moveFormula(formula, home, move)

describe('moveFormula', () => {
  it('follows inserted lines and keeps marks, letter case, spaces and everything it does not know', () => {
    const move = insertRows(3, 2)
    expect(on('SUM( A1:$B$10 , c5 )*a2', move)).toBe('SUM( A1:$B$12 , c7 )*a2')
    expect(on('B:C+$4:7', move)).toBe('B:C+$6:9')
    expect(on('Data!A5&data!A5&Other!A5&"A5"&LOG10(A5)&A5_x', move)).toBe(
      'Data!A7&data!A7&Other!A5&"A5"&LOG10(A7)&A5_x',
    )
    expect(on('A5#+@A5', move)).toBe('A7#+@A7')
    expect(on('Data!A5+A5', move, 'Other')).toBe('Data!A7+A5')
    expect(on('Data!A5+A5', move, '')).toBe('Data!A7+A5')
    expect(on('SUM(Data!A1 : Data!A5)', move, 'Other')).toBe('SUM(Data!A1 : Data!A7)')
    expect(on('SUM(B10:A2)', move)).toBe('SUM(A2:B12)')
  })

  it('leaves table columns, other workbooks and sheet spans, and reads on behind them', () => {
    const move = insertRows(3)
    expect(on("SUM(Items['# Cost])+A5", move)).toBe("SUM(Items['# Cost])+A6")
    expect(on("Items[[#This Row],[It''s A5]]+Items[A5]+A5", move)).toBe(
      "Items[[#This Row],[It''s A5]]+Items[A5]+A6",
    )
    expect(on("[1]Data!A5+'[Book A5.xlsx]Data'!A5+A5", move)).toBe(
      "[1]Data!A5+'[Book A5.xlsx]Data'!A5+A6",
    )
    expect(on("SUM(Data:Mar!B5)+SUM('Data:My Mar'!B5)+A5", move)).toBe(
      "SUM(Data:Mar!B5)+SUM('Data:My Mar'!B5)+A6",
    )
    expect(on('_xlfn.XLOOKUP(A5,_xlfn.ANCHORARRAY(B5),C:C)', move)).toBe(
      '_xlfn.XLOOKUP(A6,_xlfn.ANCHORARRAY(B6),C:C)',
    )
  })

  it('writes #REF! for deleted cells, after the name of their sheet, and shrinks a range', () => {
    expect(on('A3+Data!A3+A4', deleteRows(3))).toBe('#REF!+Data!#REF!+A3')
    expect(on('SUM(A2:A5)+SUM(A3:A5)+SUM(A1:A3)+SUM(3:4)', deleteRows(3, 2))).toBe(
      'SUM(A2:A3)+SUM(A3:A3)+SUM(A1:A2)+SUM(#REF!)',
    )
    expect(on('SUM(Data!A3:Data!A4)', deleteRows(3, 2), 'Other')).toBe('SUM(Data!#REF!)')
  })

  it('stops a far end at the edge of the grid; a cell or a near end past it is gone', () => {
    const move = insertRows(1, 2)
    expect(on('SUM(B2:B1048576)+SUM(A:A)+SUM(A1:A1048576)', move)).toBe(
      'SUM(B4:B1048576)+SUM(A:A)+SUM(A1:A1048576)',
    )
    expect(on('A1048575+SUM(A1048575:A1048576)', move)).toBe('#REF!+SUM(#REF!)')
    expect(moveRange('E1:XFD1', S, { ...move, axis: 'column' })).toBe('G1:XFD1')
  })

  it('takes a reference along with a moved block only when it lies wholly inside', () => {
    const move = block(area(2, 4, 1, 1), 10, 3)
    expect(on('B3+SUM($B$2:B4)+SUM(B2:B5)+D10', move)).toBe('D11+SUM($D$10:D12)+SUM(B2:B5)+D10')
    const column = block(area(1, 1_048_576, 1, 1), 1, 4)
    expect(on('SUM(B:B)+B7', column)).toBe('SUM(E:E)+E7')
  })

  it('names the sheet for what crosses to another one', () => {
    const move = block(area(2, 4, 1, 1), 10, 3, 'Year 1')
    expect(on('B3+Data!B3+B9', move)).toBe("'Year 1'!D11+'Year 1'!D11+B9")
    expect(on('Data!B3+B3', move, 'Other')).toBe("'Year 1'!D11+B3")
    expect(on('SUM(Data!$B$2:$B$4)', move, '')).toBe("SUM('Year 1'!$D$10:$D$12)")
    // the formula goes with the block
    expect(moveFormula('B3+B9+Data!B9+Other!B3+Items[A]', S, move, 'Year 1')).toBe(
      'D11+Data!B9+Data!B9+Other!B3+Items[A]',
    )
  })

  it('moves only the band that inserted and deleted cells push', () => {
    const inserted: Move = {
      kind: 'insert-cells',
      axis: 'row',
      sheet: S,
      area: area(3, 4, 1, 2),
    }
    expect(on('B5+C2+D5+SUM(B1:C9)+SUM(A1:C9)+SUM(B:B)+SUM(3:3)', inserted)).toBe(
      'B7+C2+D5+SUM(B1:C11)+SUM(A1:C9)+SUM(B:B)+SUM(3:3)',
    )
    expect(on('B3+B5+D3+SUM(B1:C9)', { ...inserted, kind: 'delete-cells' })).toBe(
      '#REF!+B3+D3+SUM(B1:C7)',
    )
    const right: Move = { kind: 'delete-cells', axis: 'column', sheet: S, area: area(3, 4, 1, 2) }
    expect(on('D3+D5+SUM(A3:D4)+SUM(A3:D5)', right)).toBe('B3+D5+SUM(A3:B4)+SUM(A3:D5)')
  })

  it('keeps what stays of a range torn by dragged rows, and grows it with an edge dragged outwards', () => {
    expect(on('SUM(A5:A10)', rows(7, 1, 9))).toBe('SUM(A5:A10)')
    expect(on('SUM(A5:A10)', rows(5, 1, 11))).toBe('SUM(A5:A10)')
    expect(on('SUM(A5:A10)', rows(5, 3, 6))).toBe('SUM(A5:A10)')
    expect(on('SUM(A5:A10)', rows(3, 1, 8))).toBe('SUM(A4:A10)')
    expect(on('SUM(A5:A10)', rows(7, 1, 2))).toBe('SUM(A6:A10)')
    expect(on('SUM(A5:A10)', rows(5, 1, 2))).toBe('SUM(A2:A10)')
    expect(on('SUM(A5:A10)', rows(10, 1, 15))).toBe('SUM(A5:A14)')
    expect(on('SUM(A5:A10)', rows(4, 3, 20))).toBe('SUM(A4:A7)')
    expect(on('A5+SUM(A5:A6)+A4', rows(5, 2, 2))).toBe('A2+SUM(A2:A3)+A6')
  })

  it('leaves a formula alone when rows are sorted, for only their own formulas change', () => {
    expect(on('A2', { kind: 'sort', sheet: S, area: area(2, 3, 0, 1), rows: [2, 1] })).toBe('A2')
  })

  it('writes #REF! for what stood on a removed sheet', () => {
    const removed: Move = { kind: 'remove-sheet', sheet: S }
    expect(on('Data!A1+SUM(Data!B2:Data!B9)+A1+"Data!A1"', removed, 'Other')).toBe(
      '#REF!+SUM(#REF!)+A1+"Data!A1"',
    )
    expect(moveRange('A1:B2', S, removed)).toBeNull()
    expect(moveRange('A1:B2', 'Other', removed)).toBe('A1:B2')
    expect(moveLocation('Data!A1', 'Other', removed)).toBe('Data!A1')
    expect(cellMover(S, removed)(1, 1)).toBeNull()
  })

  it('renames a sheet and a name wherever they stand as such', () => {
    const rename: Move = { kind: 'rename', sheet: S, newName: "Bob's" }
    expect(on('Data!A1+SUM(Data:Mar!A1)+"Data!A1"', rename)).toBe(
      `'Bob''s'!A1+SUM('Bob''s:Mar'!A1)+"Data!A1"`,
    )
    const name: Move = { kind: 'rename-name', sheet: '', name: 'Rate', newName: 'Tax' }
    expect(
      on(
        `rate*2+Rate2+"Rate"+Items[Rate]+Items[[#All],[Rate]]+Rate!A1+'Rate'!A1+Data!Rate+[1]!Rate+[1]Data!Rate+Rate`,
        name,
      ),
    ).toBe(
      `Tax*2+Rate2+"Rate"+Items[Rate]+Items[[#All],[Rate]]+Rate!A1+'Rate'!A1+Data!Rate+[1]!Rate+[1]Data!Rate+Tax`,
    )
    expect(on('Rate+Data!Rate+Other!Rate', { ...name, sheet: S })).toBe('Tax+Data!Tax+Other!Rate')
    expect(on('[0]!Rate', name)).toBe('[0]!Tax')
    expect(on('[0]!Rate', { ...name, sheet: S })).toBe('[0]!Rate')
    expect(on('Rate+Data!Rate', { ...name, sheet: S }, 'Other')).toBe('Rate+Data!Tax')
    expect(on('Rate(1)+1.5E3+A$1', name)).toBe('Tax(1)+1.5E3+A$1')
  })
})

describe('moveRange, moveRanges, moveRule and moveLocation', () => {
  it('drops ranges that are gone and those a block covers', () => {
    expect(moveRange('$B$3:$C$9', S, deleteRows(4, 2))).toBe('$B$3:$C$7')
    expect(moveRange('B4:C5', S, deleteRows(4, 2))).toBeNull()
    expect(moveRange('B4:C5', 'Other', deleteRows(4, 2))).toBe('B4:C5')
    const move = block(area(2, 4, 1, 1), 10, 3, 'Other')
    expect(moveRange('B2:B3', S, move)).toBeNull()
    expect(moveRange('D10', 'Other', move)).toBeNull()
    expect(moveRange('D10', S, move)).toBe('D10')
    expect(moveRanges('A1 B4:B5  C9', S, deleteRows(4, 2))).toBe('A1 C7')
    expect(moveRanges('A1  B2', S, deleteRows(4, 2))).toBe('A1  B2')
    expect(moveRanges('B4 B5', S, deleteRows(4, 2))).toBeNull()
  })

  it('writes the formulas of a rule for the first cell that is left', () => {
    const rule = { ranges: 'A2:G16', formulas: ['$D2="Done"', '$K$1>$D2', 'Other!$A2'] }
    expect(moveRule(rule, S, deleteRows(2))).toEqual({
      ranges: 'A2:G15',
      formulas: ['$D2="Done"', '$K$1>$D2', 'Other!$A3'],
    })
    expect(moveRule(rule, S, insertRows(5))).toEqual({ ...rule, ranges: 'A2:G17' })
    expect(moveRule(rule, S, insertRows(1))).toEqual({
      ranges: 'A3:G17',
      formulas: ['$D3="Done"', '$K$2>$D3', 'Other!$A2'],
    })
    expect(moveRule({ ranges: 'A2:A3 C5:C9', formulas: ['B2'] }, S, deleteRows(2, 2))).toEqual({
      ranges: 'C3:C7',
      formulas: ['D3'],
    })
    expect(moveRule(rule, S, deleteRows(1, 30))).toBeNull()
    expect(moveRule({ ranges: 'A2:A5', formulas: ['$D2'] }, S, rows(4, 1, 2))).toEqual({
      ranges: 'A2:A5',
      formulas: ['$D2'],
    })
    const down = block(area(2, 3, 0, 1), 20, 0)
    expect(moveRule({ ranges: 'A2:A3 A5', formulas: ['$D2+B2'] }, S, down)).toEqual({
      ranges: 'A20:A21 A5',
      formulas: ['$D2+B20'],
    })
    expect(moveRule(rule, S, { kind: 'rename', sheet: 'Other', newName: 'New' })).toEqual({
      ...rule,
      formulas: ['$D2="Done"', '$K$1>$D2', 'New!$A2'],
    })
  })

  it('moves the place a link opens and keeps the text when that is deleted', () => {
    expect(moveLocation('Data!A5', 'Other', insertRows(3))).toBe('Data!A6')
    expect(moveLocation('#Sales Data!A5', 'Other', { ...insertRows(3), sheet: 'Sales Data' })).toBe(
      "#'Sales Data'!A6",
    )
    expect(moveLocation('A5', S, insertRows(3))).toBe('A6')
    expect(moveLocation('A5', 'Other', insertRows(3))).toBe('A5')
    expect(moveLocation('Data!A5', 'Other', deleteRows(5))).toBe('Data!A5')
    expect(moveLocation('https://x.example/A5', S, insertRows(3))).toBe('https://x.example/A5')
    expect(moveLocation('Data!Rate', S, { kind: 'rename', sheet: S, newName: 'My Data' })).toBe(
      "'My Data'!Rate",
    )
    const name: Move = { kind: 'rename-name', sheet: '', name: 'Rate', newName: 'Tax' }
    expect(moveLocation('Rate', S, name)).toBe('Tax')
    expect(moveLocation('Data!B3', S, block(area(2, 4, 1, 1), 10, 3, 'Year 1'))).toBe(
      "'Year 1'!D11",
    )
  })
})

describe('offsetFormula', () => {
  it('moves what is not pinned, other workbooks and sheet spans too', () => {
    expect(offsetFormula('A1+$A1+A$1+$A$1+b:c+$3:4', 2, 1)).toBe('B3+$A3+B$1+$A$1+c:d+$3:6')
    expect(offsetFormula("[1]Data!A1+'[Bo''ok.xlsx]My Data'!A1+Jan:Mar!B2", 1, 0)).toBe(
      "[1]Data!A2+'[Bo''ok.xlsx]My Data'!A2+Jan:Mar!B3",
    )
    expect(offsetFormula(`Items['# A1]+"[1]Data!A1"+Items[A1]+A1`, 1, 0)).toBe(
      `Items['# A1]+"[1]Data!A1"+Items[A1]+A2`,
    )
    expect(offsetFormula('SUM(Data!A1:Data!A3)', 1, 0)).toBe('SUM(Data!A2:Data!A4)')
    expect(offsetFormula('SUM(A$5:A7)', -4, 0)).toBe('SUM(A3:A$5)')
    expect(offsetFormula('$A$1', 1, 1, true)).toBe('$B$2')
    expect(offsetFormula('SUM(A:A)+SUM(A1:A1048576)', 5, 0)).toBe('SUM(A:A)+SUM(A1:A1048576)')
  })

  it('says #REF! or nothing when a reference leaves the grid, as asked', () => {
    expect(offsetFormula('A1+Data!A1+B3', -1, 0)).toBe('#REF!+Data!#REF!+B2')
    expect(offsetSharedFormula('A1+B3', -1, 0)).toBeNull()
    expect(offsetSharedFormula('A2+B3', -1, 0)).toBe('A1+B2')
    expect(offsetSharedFormula('A1', 0, 0)).toBe('A1')
  })
})

/// The oracle knows nothing of references: every cell of two small sheets carries a label, the
/// moves are done on the arrays, and a formula is right when it still names the same labels.
describe('against a grid of labelled cells', () => {
  const HEIGHT = 40
  const WIDTH = 30
  type Grid = number[][]
  const names = ['Data', 'Year 1']
  let seed = 1
  const random = (below: number) => {
    seed = (seed * 48271) % 2147483647
    return seed % below
  }
  let label = 0
  const fresh = () => ++label
  const grid = (): Grid =>
    Array.from({ length: HEIGHT }, () => Array.from({ length: WIDTH }, () => fresh()))

  const transpose = (cells: Grid): Grid => cells[0]!.map((_, c) => cells.map((row) => row[c]!))
  const some = (max: number, size: number): [number, number] => {
    const start = random(max)
    return [start, Math.min(max, start + random(size))]
  }
  const someArea = (): Area => {
    const [startRow, endRow] = some(14, 6)
    const [startColumn, endColumn] = some(9, 4)
    return { startRow, endRow, startColumn, endColumn }
  }
  const text = (a: Area, sheet: string, home: string) => {
    const ref = `${columnLabel(a.startColumn)}$${a.startRow + 1}`
    const last = `$${columnLabel(a.endColumn)}${a.endRow + 1}`
    const single = a.startRow === a.endRow && a.startColumn === a.endColumn
    const quoted = sheet === 'Data' ? sheet : `'${sheet}'`
    const prefix = sheet === home && random(3) > 0 ? '' : `${quoted}!`
    return `${prefix}${ref}${single && random(2) ? '' : `:${last}`}`
  }
  const read = (ref: string, home: string) => {
    const match = /^(?:'?([^'!]+)'?!)?\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?$/.exec(ref)
    if (!match) return undefined
    const column = (letters: string) =>
      [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1
    return {
      sheet: match[1] ?? home,
      startRow: Number(match[3]) - 1,
      startColumn: column(match[2]!),
      endRow: Number(match[5] ?? match[3]) - 1,
      endColumn: column(match[4] ?? match[2]!),
    }
  }
  const cellsOf = (book: Map<string, Grid>, a: Area & { sheet: string }) => {
    const found: number[] = []
    for (let r = a.startRow; r <= a.endRow; r++)
      for (let c = a.startColumn; c <= a.endColumn; c++)
        found.push(book.get(a.sheet)![r]?.[c] ?? -1)
    return found
  }
  const places = (book: Map<string, Grid>) => {
    const found = new Map<number, { sheet: string; row: number; column: number }>()
    for (const [sheet, cells] of book)
      cells.forEach((line, row) =>
        line.forEach((id, column) => found.set(id, { sheet, row, column })),
      )
    return found
  }
  const hull = (book: Map<string, Grid>, labels: Iterable<number>) => {
    const at = places(book)
    const left = [...labels].flatMap((id) => at.get(id) ?? [])
    if (!left[0]) return undefined
    const lines = left.map(({ row }) => row)
    const columns = left.map(({ column }) => column)
    return {
      sheet: left[0].sheet,
      startRow: Math.min(...lines),
      endRow: Math.max(...lines),
      startColumn: Math.min(...columns),
      endColumn: Math.max(...columns),
    }
  }

  /** The move done on the arrays: a second implementation, by splices. */
  const perform = (book: Map<string, Grid>, move: Move): Map<string, Grid> => {
    const next = new Map([...book].map(([name, cells]) => [name, cells.map((row) => [...row])]))
    const cells = next.get(move.sheet)!
    const byRows = 'axis' in move && move.axis === 'row'
    const lines = 'axis' in move && !byRows ? transpose(cells) : cells
    const blank = (length: number) => Array.from({ length }, fresh)
    if (move.kind === 'insert')
      lines.splice(move.at, 0, ...Array.from({ length: move.count }, () => blank(lines[0]!.length)))
    if (move.kind === 'delete') lines.splice(move.at, move.count)
    if (move.kind === 'reorder') {
      const taken = lines.splice(move.from, move.count)
      lines.splice(move.before > move.from ? move.before - move.count : move.before, 0, ...taken)
    }
    if (move.kind === 'insert-cells' || move.kind === 'delete-cells') {
      const a = move.area
      const [first, last] = byRows ? [a.startColumn, a.endColumn] : [a.startRow, a.endRow]
      const [start, end] = byRows ? [a.startRow, a.endRow] : [a.startColumn, a.endColumn]
      for (let side = first; side <= last; side++) {
        const band = lines.map((line) => line[side]!)
        if (move.kind === 'insert-cells') band.splice(start, 0, ...blank(end - start + 1))
        else band.push(...(band.splice(start, end - start + 1), blank(end - start + 1)))
        lines.forEach((line, index) => (line[side] = band[index]!))
      }
    }
    if (move.kind === 'block') {
      const a = move.from
      const taken = cells
        .slice(a.startRow, a.endRow + 1)
        .map((row) => row.slice(a.startColumn, a.endColumn + 1))
      for (let r = a.startRow; r <= a.endRow; r++)
        for (let c = a.startColumn; c <= a.endColumn; c++) cells[r]![c] = fresh()
      const target = next.get(move.toSheet)!
      taken.forEach((row, r) =>
        row.forEach((id, c) => (target[move.toRow + r]![move.toColumn + c] = id)),
      )
    }
    if (move.kind === 'sort') {
      const a = move.area
      const before = cells.map((row) => [...row])
      move.rows.forEach((from, index) => {
        for (let c = a.startColumn; c <= a.endColumn; c++)
          cells[a.startRow + index]![c] = before[from]![c]!
      })
    }
    next.set(move.sheet, 'axis' in move && !byRows ? transpose(lines) : lines)
    return next
  }

  const someMove = (): Move => {
    const sheet = names[random(2)]!
    const axis = random(2) ? 'row' : 'column'
    const [at, end] = some(axis === 'row' ? 14 : 9, 3)
    const count = end - at + 1
    switch (random(6)) {
      case 0:
        return { kind: 'insert', axis, sheet, at, count }
      case 1:
        return { kind: 'delete', axis, sheet, at, count }
      case 2: {
        const before = random(2) && at > 0 ? random(at) : at + count + 1 + random(4)
        return { kind: 'reorder', axis, sheet, from: at, count, before }
      }
      case 3:
        return { kind: random(2) ? 'insert-cells' : 'delete-cells', axis, sheet, area: someArea() }
      case 4: {
        const a = someArea()
        const order = Array.from({ length: a.endRow - a.startRow + 1 }, (_, i) => a.startRow + i)
        for (let i = order.length - 1; i > 0; i--) {
          const j = random(i + 1)
          ;[order[i], order[j]] = [order[j]!, order[i]!]
        }
        return { kind: 'sort', sheet, area: a, rows: order }
      }
      default:
        return {
          kind: 'block',
          sheet,
          from: someArea(),
          toSheet: names[random(2)]!,
          toRow: random(14),
          toColumn: random(9),
        }
    }
  }

  it('a cell goes where its label goes', () => {
    for (let run = 0; run < 200; run++) {
      seed = run * 7919 + 1
      const book = new Map(names.map((name) => [name, grid()]))
      const move = someMove()
      const after = places(perform(book, move))
      const go = cellMover(move.sheet, move)
      const overwrites = move.kind === 'block' ? cellMover(move.toSheet, move) : go
      for (let r = 0; r < 25; r++)
        for (let c = 0; c < 15; c++)
          for (const [sheet, mover] of [
            [move.sheet, go],
            ...(move.kind === 'block' ? [[move.toSheet, overwrites] as const] : []),
          ] as const) {
            const to = mover(r, c)
            const place = after.get(book.get(sheet)![r]![c]!)
            const same =
              to?.sheet === place?.sheet && to?.row === place?.row && to?.column === place?.column
            if (!same) expect(to, `${JSON.stringify(move)} ${sheet} ${r},${c}`).toEqual(place)
          }
    }
  })

  it('a formula reads the same cells after any run of moves', () => {
    let torn = 0
    for (let run = 0; run < 600; run++) {
      seed = run * 104729 + 1
      let book = new Map(names.map((name) => [name, grid()]))
      const home = names[random(2)]!
      let ref = text(someArea(), names[random(2)]!, home)
      for (let step = 0; step < 4; step++) {
        const move = someMove()
        const was = read(ref, home)!
        const labels = cellsOf(book, was)
        const after = perform(book, move)
        const next = moveFormula(ref, home, move)
        const say = `run ${run}: ${home}: ${ref} -> ${next} after ${JSON.stringify(move)}`
        const survivors = new Set(labels)
        const expected = hull(after, survivors)
        const inside = (outer: Area) =>
          was.startRow >= outer.startRow &&
          was.endRow <= outer.endRow &&
          was.startColumn >= outer.startColumn &&
          was.endColumn <= outer.endColumn
        const stays =
          was.sheet !== move.sheet ||
          move.kind === 'sort' ||
          (move.kind === 'block' && !inside(move.from)) ||
          ((move.kind === 'insert-cells' || move.kind === 'delete-cells') &&
            (move.axis === 'row'
              ? was.startColumn < move.area.startColumn || was.endColumn > move.area.endColumn
              : was.startRow < move.area.startRow || was.endRow > move.area.endRow))
        if (stays) expect(next, say).toBe(ref)
        else if (!expected) {
          expect(next.endsWith('#REF!'), say).toBe(true)
          break
        } else {
          const now = read(next, home)!
          expect(now, say).toBeDefined()
          const size = (a: Area) => (a.endRow - a.startRow + 1) * (a.endColumn - a.startColumn + 1)
          if (move.kind === 'reorder' && size(expected) !== size(was)) {
            // torn: it begins and ends with its own cells, and none that stayed is missing
            torn++
            const { from, count } = move
            const [low, high] =
              move.axis === 'row' ? [was.startRow, was.endRow] : [was.startColumn, was.endColumn]
            const found = new Set(cellsOf(after, now))
            for (let line = low; line <= high; line++) {
              if (line >= from && line < from + count) continue
              const id = book.get(was.sheet)![move.axis === 'row' ? line : was.startRow]![
                move.axis === 'row' ? was.startColumn : line
              ]!
              expect(found.has(id), say).toBe(true)
            }
            const cells = cellsOf(after, now)
            expect(survivors.has(cells[0]!) && survivors.has(cells.at(-1)!), say).toBe(true)
          } else expect(now, say).toEqual(expected)
        }
        ref = next
        book = after
      }
    }
    expect(torn).toBeGreaterThan(10)
  })

  it('a rule that reads its own row still does, whichever lines go', () => {
    for (let run = 0; run < 800; run++) {
      seed = run * 15485863 + 1
      const book = new Map(names.map((name) => [name, grid()]))
      const [startRow, endRow] = some(14, 8)
      const move = someMove()
      // whole rows: only then does every cell keep its row
      if (!('axis' in move) || move.axis !== 'row' || !('at' in move || 'from' in move)) continue
      const rule = { ranges: `A${startRow + 1}:C${endRow + 1}`, formulas: [`E${startRow + 1}>1`] }
      const after = perform(book, move)
      const next = moveRule(rule, move.sheet, move)
      const column = (cells: Grid, r: number) => cells[r]![4]!
      const before = book.get(move.sheet)!
      const now = after.get(move.sheet)!
      if (next === null) {
        for (let r = startRow; r <= endRow; r++)
          expect(now.some((row) => row[4] === column(before, r))).toBe(false)
        continue
      }
      const box = read(next.ranges, 'Data')!
      expect(next.formulas, JSON.stringify(move)).toEqual([`E${box.startRow + 1}>1`])
    }
  })
})
