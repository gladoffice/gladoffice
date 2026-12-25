// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet-screen.md, The filters of a sheet and its tables: random series of
// edits against a model that knows nothing of the grid: a line is hidden when a criterion over it
// leaves it out, or by hand.
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { areaText } from '@gladoffice/xlsx-gateway/glad/move-references'
import { IUndoRedoService } from '@univerjs/core'
import { afterAll, expect, it } from 'vitest'
import { filtersOn } from '../src/renderer/univer-sync/grid-filters'
import { editWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'
import { withTables } from './helpers/table-workbook'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())
type Fixture = Awaited<ReturnType<typeof editWorkbook>>

/** Each filter's columns, its header line and its last one; a line is a row's number in the file. */
const PLACES = {
  One: { columns: [0, 1], header: 1, last: 5 },
  Two: { columns: [0, 1], header: 7, last: 10 },
  Mine: { columns: [2, 3], header: 2, last: 9 },
  '': { columns: [3], header: 1, last: 10 },
}
type Name = keyof typeof PLACES
interface Model {
  /** the rows from the top; null: a new one */
  readonly lines: readonly (number | null)[]
  /** by filter and column, the lines it keeps */
  readonly kept: Readonly<Record<string, readonly number[]>>
  readonly byHand: readonly number[]
  readonly mine: boolean
}
const holds = (name: Name, line: number) => line > PLACES[name].header && line <= PLACES[name].last
const isHidden = ({ kept, byHand }: Model, line: number) =>
  byHand.includes(line) ||
  Object.entries(kept).some(([key, lines]) => {
    const [name] = key.split(' ') as [Name]
    return holds(name, line) && !lines.includes(line)
  })

/** The filters as the state has them, and the rows that do not show. */
function filtersOf(f: Fixture, sheetId = 'data') {
  const sheet = f.workbook.getSheetBySheetId(sheetId)!.getSheet()
  const filters = filtersOn(f.runtime, f.state, sheetId).map(({ range, columns }) => {
    const criteria = columns?.map(
      ({ colId, filters: listed }) => `${colId}: ${[...(listed?.filters ?? [])].sort()}`,
    )
    return `${areaText(range)} ${criteria?.sort().join('; ')}`
  })
  const rows = Array.from({ length: 24 }, (_, row) => row)
  return { filters: filters.sort(), hidden: rows.filter((row) => !sheet.getRowVisible(row)) }
}

async function series(seed: number) {
  let random = seed * 7919
  const below = (limit: number) =>
    ((random = (random * 1_103_515_245 + 12_345) % 2_147_483_648) >> 8) % limit
  const own = seed % 2 === 0
  const file = withTables(['A1:B5', 'A7:B10'], ['', ''], own ? '<autoFilter ref="D1:D10"/>' : '')
  const f = await editWorkbook(client, file, 0, { rows: true })
  f.workbook.setActiveSheet(f.worksheet)
  let undos = 0
  const history = f.runtime.univer.__getInjector().get(IUndoRedoService)
  const watch = history.undoRedoStatus$.subscribe((status) => (undos = status.undos))
  let now: Model = {
    lines: Array.from({ length: 10 }, (_, at) => at + 1),
    kept: {},
    byHand: [],
    mine: false,
  }
  const done: Model[] = []
  let undone: Model[] = []
  const trail: string[] = []
  const step = async (what: string, act: () => unknown, next: Partial<Model>) => {
    const had = undos
    trail.push(what)
    await act()
    if (undos === had) return
    done.push(now)
    undone = []
    now = { ...now, ...next }
  }
  const select = (row: number, column: number, rows = 1, columns = 1) =>
    f.worksheet.setActiveRange(f.worksheet.getRange(row, column, rows, columns))
  const wholeRows = (startRow: number, endRow = startRow) => ({
    range: { startRow, endRow, startColumn: 0, endColumn: 25, rangeType: 1 },
  })
  const names = () => ['One', 'Two', ...(own ? [''] : []), ...(now.mine ? ['Mine'] : [])] as Name[]
  const linesOf = (name: Name) => now.lines.filter((line) => line && holds(name, line)) as number[]
  const table = { sheetId: 'data', name: 'Mine', tableName: 'Mine' }

  for (let n = 0; n < 16; n += 1) {
    const kind = below(13)
    const name = names()[below(names().length)]!
    const column = PLACES[name].columns[below(PLACES[name].columns.length)]!
    const row = below(now.lines.length)
    const line = now.lines[row]
    if (kind < 4) {
      const kept = linesOf(name).filter(() => below(3) > 0)
      const clears = kind === 3
      if (!kept.length) continue
      select(now.lines.indexOf(linesOf(name)[0]!), column)
      const { [`${name} ${column}`]: _, ...others } = now.kept
      const criteria = clears
        ? null
        : { colId: column, filters: { filters: kept.map((one) => `${one * 10 + column}`) } }
      await step(
        `${name || 'own'} ${column} ${clears ? 'clear' : kept}`,
        () => f.command('sheet.command.set-filter-criteria', { col: column, criteria }),
        { kept: clears ? others : { ...others, [`${name} ${column}`]: kept } },
      )
    } else if (kind === 4) {
      const lines = [...now.lines]
      lines.splice(row, 0, null)
      await step(
        `insert at ${row + 1}`,
        () => f.command('sheet.command.insert-row', { ...wholeRows(row), direction: 0 }),
        { lines },
      )
    } else if (kind === 5 || kind === 6) {
      const last = Math.min(row + below(3), now.lines.length - 1)
      const picked = now.lines.slice(row, last + 1)
      const left = now.lines.filter((_, at) => {
        const hidden = !f.worksheet.getSheet().getRowVisible(at)
        // a row hidden by hand goes with the others, one that a filter hides stays
        return at < row || at > last || (hidden && f.worksheet.getSheet().getRowFiltered(at))
      })
      const spared = picked.filter((one) => one && !now.byHand.includes(one) && isHidden(now, one))
      expect(left, trail.join(', ')).toEqual(expect.arrayContaining(spared))
      const headers = picked.some((one) => one && [1, 2, 7].includes(one))
      // the grid library's Undo of it hides another row, with filters and without
      if (picked.some((one) => one && now.byHand.includes(one))) continue
      if (headers || names().some((one) => !linesOf(one).some((at) => left.includes(at)))) continue
      select(row, 0, last - row + 1, 26)
      await step(
        `delete ${picked}`,
        () => f.command('sheet.command.remove-row', wholeRows(row, last)),
        { lines: left },
      )
    } else if (kind === 7) {
      if (!line || now.byHand.includes(line) || isHidden(now, line)) continue
      await step(`hide ${line}`, () => f.worksheet.hideRows(row, 1), {
        byHand: [...now.byHand, line],
      })
    } else if (kind === 8 && !own) {
      const { 'Mine 2': _2, 'Mine 3': _3, ...others } = now.kept
      const [top, bottom] = [2, 9].map((one) => now.lines.indexOf(one))
      if (!now.mine && (top! < 0 || bottom! < 0)) continue
      await step(
        now.mine ? 'delete table' : 'add table',
        () =>
          f.runOps([
            now.mine
              ? { op: 'delete_table', ...table }
              : { op: 'add_table', range: `C${top! + 1}:D${bottom! + 1}`, ...table },
          ]),
        { mine: !now.mine, kept: others },
      )
    } else if (kind === 9 || kind === 10) {
      if (!done.length) continue
      trail.push('undo')
      await f.command('univer.command.undo')
      undone.push(now)
      now = done.pop()!
    } else if (kind === 11) {
      if (!undone.length) continue
      trail.push('redo')
      await f.command('univer.command.redo')
      done.push(now)
      now = undone.pop()!
    } else {
      select(below(10), below(4))
      trail.push('look')
    }
    // a new row has no line, and hides or not as the filter was applied before or after it came
    const { hidden } = filtersOf(f)
    const seen = now.lines.filter((one, at) => one && hidden.includes(at))
    const wanted = now.lines.filter((one) => one && isHidden(now, one))
    expect(seen, trail.join(', ')).toEqual(wanted)
  }
  const where = trail.join(', ')
  await f.runOps([{ op: 'duplicate_sheet', sheetId: 'data', name: 'Copy' }])
  watch.unsubscribe()
  const { bytes } = await f.saved().catch((error: Error) => {
    throw new Error(`${where}: ${error.message}`)
  })
  const here = filtersOf(f)
  const criteria = here.filters.join(' ').match(/\d+: \d/g) ?? []
  expect(criteria, where).toHaveLength(Object.keys(now.kept).length)
  const copy = f.workbook.getSheetByName('Copy')
  // the copy stands behind its source
  const [files, there] = [[0, ...(copy ? [1] : [])], [here]]
  if (copy) {
    const copied = filtersOf(f, copy.getSheetId())
    there.push(copied)
    // the copy has no table of this session, and so not its filter
    const kept = Object.entries(now.kept).filter(([key]) => !key.startsWith('Mine'))
    const inCopy = { ...now, kept: Object.fromEntries(kept) }
    const seen = now.lines.filter((line, row) => line && copied.hidden.includes(row))
    expect(copied.filters, where).toEqual(here.filters.filter((one) => !one.startsWith('C')))
    expect(seen, where).toEqual(now.lines.filter((line) => line && isHidden(inCopy, line)))
  }
  f.dispose()
  for (const [n, at] of files.entries()) {
    const g = await editWorkbook(client, bytes, at, { rows: true })
    expect(filtersOf(g), `${where}; sheet ${at}`).toEqual(there[n])
    g.dispose()
  }
}
const SEEDS = Array.from({ length: 48 }, (_, at) => at + 1)
it.each(SEEDS)('a random series of edits leaves every filter as the file has it, seed %i', series)
