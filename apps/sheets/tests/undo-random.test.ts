// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Undo of deleted rows and columns: whatever is edited,
// undone and redone, the save writes what the grid shows, and a history step always stands
// for the same lines of the file.
import { afterEach, expect, it } from 'vitest'
import { IUndoRedoService, type IRange } from '@univerjs/core'
import { toSaveStructuralOps, type StructuralJournalOp } from '../src/renderer/edit-journal'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

type Axis = 'row' | 'col'
const ROWS = 20
const COLUMNS = 6
let dispose = () => {}
afterEach(() => dispose())

/** the grid as an opened file of ROWS × COLUMNS cells: no journal, no history */
async function open() {
  const f = ribbonOpsFixture()
  dispose = () => {
    dispose = () => {}
    f.dispose()
  }
  // its formula on Data!A1 would become #REF! with that row or column
  f.sheet('total').getRange('A1').clear()
  const file = Array.from({ length: ROWS }, (_, r) =>
    Array.from({ length: COLUMNS }, (_, c) => `f${r}.${c}`),
  )
  f.sheet().getRange('A1:F20').setValues(file)
  await settle()
  const { editJournal: journal } = f.state
  journal.cells.clear()
  journal.structuralOps.clear()
  const history = f.runtime.univer.__getInjector().get(IUndoRedoService) as IUndoRedoService & {
    _undoStacks: Map<string, unknown[]>
  }
  history.clearUndoRedo(f.workbook.getId())

  const span = (axis: Axis, start: number, count: number) =>
    axis === 'row'
      ? { startRow: start, endRow: start + count - 1, startColumn: 0, endColumn: 9 }
      : { startRow: 0, endRow: 39, startColumn: start, endColumn: start + count - 1 }
  const ops = () => toSaveStructuralOps(journal) as unknown as StructuralJournalOp[]
  /** the file's line each saved line comes from; null: a blank one */
  const lines = (axis: Axis) => {
    const map: (number | null)[] = Array.from({ length: 60 }, (_, i) => i)
    for (const op of ops()) {
      if (op.kind === `remove-${axis}s` && 'index' in op) map.splice(op.index, op.count)
      if (op.kind === `insert-${axis}s` && 'index' in op)
        map.splice(op.index, 0, ...Array<null>(op.count).fill(null))
    }
    return map
  }
  return {
    set: (address: string, value: string) => f.sheet().getRange(address).setValue(value),
    remove: (axis: Axis, start: number, count: number) =>
      f.runtime.univerAPI.executeCommand(`sheet.command.remove-${axis}`, {
        range: { ...span(axis, start, count), rangeType: axis === 'row' ? 1 : 2 },
      }),
    insert: (axis: Axis, start: number, count: number) =>
      f.runtime.univerAPI.executeCommand(`sheet.command.insert-${axis}-by-range`, {
        unitId: f.workbook.getId(),
        subUnitId: 'data',
        range: span(axis, start, count),
        direction: axis === 'row' ? 0 : 2,
      }),
    height: (row: number, height: number) => f.sheet().setRowHeights(row, 1, height),
    merge: (address: string) => f.sheet().getRange(address).merge({ isForceMerge: true }),
    undo: () => f.runtime.univerAPI.undo(),
    redo: () => f.runtime.univerAPI.redo(),
    depth: () => history._undoStacks.get(f.workbook.getId())?.length ?? 0,
    lines: () => JSON.stringify([lines('row').slice(0, 24), lines('col').slice(0, 10)]),
    ops,
    /** every cell and merge the save would write otherwise than the grid shows it */
    problems() {
      const out: string[] = []
      const sheet = f.workbook.getSheetBySheetId('data')!.getSheet()
      const [rows, columns] = [lines('row'), lines('col')]
      for (let r = 0; r < 30; r++)
        for (let c = 0; c < 9; c++) {
          const entry = journal.cells.get('data')?.get(`${r}:${c}`)
          const saved = entry?.hasValue
            ? entry.value
            : file[rows[r] ?? ROWS]?.[columns[c] ?? COLUMNS]
          const shown = sheet.getCellRaw(r, c)?.v
          if ((saved ?? '') !== (shown ?? '')) out.push(`${r}:${c} saves ${saved}, shows ${shown}`)
        }
      const saved = savedMerges(ops()).map(name).sort().join(' ')
      const shown = sheet.getMergeData().map(name).sort().join(' ')
      return saved === shown ? out : [...out, `merges save ${saved}, show ${shown}`]
    },
  }
}

const name = (range: IRange) =>
  `${range.startRow}-${range.endRow}/${range.startColumn}-${range.endColumn}`

/** the merges the save's row and column operations leave of a file without any */
function savedMerges(ops: StructuralJournalOp[]): IRange[] {
  let merges: IRange[] = []
  for (const op of ops) {
    if ('index' in op) {
      const { index, count, kind } = op
      const [start, end] = kind.endsWith('rows')
        ? (['startRow', 'endRow'] as const)
        : (['startColumn', 'endColumn'] as const)
      const last = index + count - 1
      merges = merges.flatMap((merge) => {
        const [from, to] = [merge[start], merge[end]]
        if (kind.startsWith('insert'))
          return {
            ...merge,
            [start]: from >= index ? from + count : from,
            [end]: to >= index ? to + count : to,
          }
        if (from >= index && to <= last) return []
        return {
          ...merge,
          [start]: from > last ? from - count : Math.min(from, index),
          [end]: to > last ? to - count : Math.min(to, index - 1),
        }
      })
      // one cell is no merge
      merges = merges.filter((m) => m.startRow < m.endRow || m.startColumn < m.endColumn)
    } else if (op.kind === 'merge-cells') {
      merges = [...merges.filter((merge) => name(merge) !== name(op.range)), op.range]
    } else if (op.kind === 'unmerge-cells') {
      const { startRow, endRow, startColumn, endColumn } = op.range
      merges = merges.filter(
        (merge) =>
          merge.endRow < startRow ||
          merge.startRow > endRow ||
          merge.endColumn < startColumn ||
          merge.startColumn > endColumn,
      )
    }
  }
  return merges
}

const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const SEEDS = Number(process.env.UNDO_SEEDS ?? 12)
it.each(['height', 'merge'] as const)(
  'random edits with a %s, undone and redone: the save writes what the grid shows',
  async (extra) => {
    const failures: string[] = []
    for (let seed = 1; seed <= SEEDS; seed++) {
      const grid = await open()
      const next = random(seed)
      const pick = (count: number) => Math.floor(next() * count)
      const trail: string[] = []
      /** the file's lines at each depth of the history */
      const at = [grid.lines()]
      const run = async (label: string, edit: () => unknown) => {
        trail.push(label)
        await edit()
        await settle()
      }
      const check = () => {
        const wrong = grid.problems().slice(0, 4)
        const lines = grid.lines()
        const depth = grid.depth()
        if (lines !== (at[depth] ??= lines)) wrong.push(`lines ${lines} instead of ${at[depth]}`)
        if (wrong.length)
          failures.push(
            `seed ${seed}: ${[...trail, ...wrong].join('; ')}; ${JSON.stringify(grid.ops())}`,
          )
        return wrong.length === 0
      }
      let fine = true
      for (let step = 0; step < 14 && fine; step++) {
        const roll = pick(100)
        const depth = grid.depth()
        if (roll < 35 && depth > 0) await run('undo', grid.undo)
        else if (roll < 45 && at.length > depth + 1) await run('redo', grid.redo)
        else {
          const axis = pick(4) === 0 ? 'col' : 'row'
          const start = pick(axis === 'row' ? 12 : 5)
          const count = 1 + pick(3)
          const kind = pick(6)
          at.length = depth + 1
          if (kind === 0) {
            const cell = `${'ABCDEF'[pick(6)]}${1 + pick(14)}`
            await run(`set ${cell}`, () => grid.set(cell, `u${step}`))
          } else if (kind <= 2)
            await run(`delete ${axis} ${start}+${count}`, () => grid.remove(axis, start, count))
          else if (kind <= 4)
            await run(`insert ${axis} ${start}+${count}`, () => grid.insert(axis, start, count))
          else if (extra === 'height')
            await run(`height ${start}`, () => grid.height(start, 40 + step))
          else await run(`merge ${start}`, () => grid.merge(`B${1 + start}:C${2 + start}`))
        }
        fine = check()
      }
      while (fine && grid.depth() > 0) {
        await run('undo', grid.undo)
        fine = check()
      }
      dispose()
    }
    expect(failures).toEqual([])
  },
  120_000,
)
