// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Added objects: whatever is inserted, deleted, cut, sorted,
// added, changed, undone and redone, the charts, pictures and sparklines of the session stand
// and read where a plain model of cells has them, on screen and in the save.
import { afterEach, expect, it } from 'vitest'
import { IUndoRedoService } from '@univerjs/core'
import { formatAddress, parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { toSaveSparklineAdds, toSaveVisualAdds } from '../src/renderer/edit-journal'
import type { WorkbookVisualObject } from '../src/shared/desktop-api'
import { fileSparklinesNow } from '../src/renderer/moved-file-state'
import { insertAiImageVisual } from '../src/renderer/visual-actions'
import { applyShapeEdit } from '../src/renderer/visual-edit-sync'
import { randomBelow } from './helpers/random-below'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

interface Area {
  sheet: string
  startRow: number
  endRow: number
  startColumn: number
  endColumn: number
}
/** a sparkline: its cells and what they read */
interface Line {
  id: string
  cells: { at: Area | null; source: Area | null }[]
}
/** a chart or picture: the cells it stands on and what it reads */
interface Visual {
  id: string
  frame: Area
  refs: (Area | null)[]
}
interface Model {
  file: Line
  lines: Line[]
  visuals: Visual[]
}

const PIXEL = `data:image/png;base64,${btoa('picture')}`

const areaOf = (ref: string): Area | null => {
  if (ref.includes('#REF!')) return null
  const [sheet, cells] = ref.replaceAll(/[$']/g, '').split('!') as [string, string]
  return { sheet: sheet.toLowerCase(), ...parseRange(cells) }
}
const textOf = (area: Area | null) =>
  area
    ? `${area.sheet}!${formatAddress(area.startRow, area.startColumn)}:${formatAddress(area.endRow, area.endColumn)}`
    : 'deleted'
const holds = (outer: Area, inner: Area) =>
  outer.sheet === inner.sheet &&
  outer.startRow <= inner.startRow &&
  outer.endRow >= inner.endRow &&
  outer.startColumn <= inner.startColumn &&
  outer.endColumn >= inner.endColumn
const meets = (a: Area, b: Area) =>
  a.sheet === b.sheet &&
  a.startRow <= b.endRow &&
  a.endRow >= b.startRow &&
  a.startColumn <= b.endColumn &&
  a.endColumn >= b.startColumn

type Go = (area: Area) => Area | null
/** cells and ranges after inserted (count > 0) or deleted lines */
const linesMoved =
  (sheet: string, axis: 'Row' | 'Column', index: number, count: number): Go =>
  (area) => {
    if (area.sheet !== sheet) return area
    let [start, end] = [area[`start${axis}`], area[`end${axis}`]]
    if (count > 0) {
      if (start >= index) start += count
      if (end >= index) end += count
    } else {
      const after = index - count
      start = start >= after ? start + count : Math.min(start, index)
      end = end >= after ? end + count : Math.min(end, index - 1)
      if (end < start) return null
    }
    return { ...area, [`start${axis}`]: start, [`end${axis}`]: end }
  }
/** the frame of an object: a mark in deleted lines stands at the first line after them */
const frameMoved =
  (sheet: string, axis: 'Row' | 'Column', index: number, count: number): Go =>
  (area) => {
    if (area.sheet !== sheet) return area
    const mark = (at: number) =>
      at < index ? at : count > 0 ? at + count : Math.max(at + count, index)
    return {
      ...area,
      [`start${axis}`]: mark(area[`start${axis}`]),
      [`end${axis}`]: mark(area[`end${axis}`]),
    }
  }

function moved(model: Model, go: Go, frame: Go = (area) => area): Model {
  const line = ({ id, cells }: Line): Line => ({
    id,
    cells: cells.map(({ at, source }) => ({ at: at && go(at), source: source && go(source) })),
  })
  return {
    file: line(model.file),
    lines: model.lines.map(line),
    visuals: model.visuals.map((visual) => ({
      ...visual,
      frame: frame(visual.frame)!,
      refs: visual.refs.map((ref) => ref && go(ref)),
    })),
  }
}

/** the model after a cut, or null where a range is cut in two or partly covered */
function cut(model: Model, from: Area, to: Area): Model | null {
  const reads = [
    ...[model.file, ...model.lines].flatMap(({ cells }) =>
      cells.flatMap(({ at, source }) => (at && source ? [source] : [])),
    ),
    ...model.visuals.flatMap(({ refs }) => refs.filter((ref) => ref !== null)),
  ]
  if (meets(from, to) || to.startRow < 0 || to.startColumn < 0) return null
  if (reads.some((ref) => (meets(ref, from) && !holds(from, ref)) || meets(ref, to))) return null
  const [rows, columns] = [to.startRow - from.startRow, to.startColumn - from.startColumn]
  // The grid refuses a cut that would take a file sparkline to another sheet.
  if (from.sheet !== to.sheet && model.file.cells.some(({ at }) => at && holds(from, at)))
    return null
  return moved(model, (area) =>
    holds(from, area)
      ? {
          sheet: to.sheet,
          startRow: area.startRow + rows,
          endRow: area.endRow + rows,
          startColumn: area.startColumn + columns,
          endColumn: area.endColumn + columns,
        }
      : meets(area, to)
        ? null
        : area,
  )
}

let dispose = () => {}
afterEach(() => dispose())

function open() {
  const f = ribbonOpsFixture(true)
  dispose = () => {
    dispose = () => {}
    f.dispose()
  }
  // the test grid draws no element over a cell
  Object.assign(f.runtime.univerAPI, { registerComponent: () => ({ dispose() {} }) })
  Object.assign(f.sheet().constructor.prototype, { addFloatDomToRange: () => null })
  Object.assign(f.state.file.sheets[0]!, {
    sparklines: [{ type: 'line', cells: [{ cell: 'E4', sourceRef: 'Data!A4:C4' }] }],
  })
  const { editJournal: journal } = f.state
  const history = f.runtime.univer.__getInjector().get(IUndoRedoService) as IUndoRedoService & {
    _undoStacks: Map<string, unknown[]>
  }
  // numbers for the charts
  const numbers = Array.from({ length: 20 }, (_, row) => [row + 1, row + 2, row + 3])
  for (const id of ['data', 'total']) f.sheet(id).getRange('B1:D20').setValues(numbers)
  history.clearUndoRedo(f.workbook.getId())
  const cells = (sheetId: string, list: readonly { cell: string; sourceRef: string }[]) =>
    list.map(
      ({ cell, sourceRef }) =>
        `${textOf(areaOf(`${sheetId}!${cell}`))} ${textOf(areaOf(sourceRef))}`,
    )
  const place = ({ sheetId, anchor }: Pick<WorkbookVisualObject, 'sheetId' | 'anchor'>) =>
    textOf({
      sheet: sheetId,
      startRow: anchor.fromRow,
      endRow: anchor.toRow,
      startColumn: anchor.fromColumn,
      endColumn: anchor.toColumn,
    })
  const reads = (refs: (string | undefined)[]) =>
    refs.map((ref) => (ref === undefined ? 'deleted' : textOf(areaOf(ref))))
  type Series = readonly { valuesRef?: string | undefined; categoriesRef?: string | undefined }[]
  const refsOf = (series: Series = []) =>
    series.flatMap(({ valuesRef, categoriesRef }) => [valuesRef, categoriesRef])
  const command = (id: string, params: object = {}) =>
    f.runtime.univerAPI.executeCommand(id, {
      unitId: f.workbook.getId(),
      subUnitId: 'data',
      ...params,
    })
  return {
    f,
    command,
    depth: () => history._undoStacks.get(f.workbook.getId())?.length ?? 0,
    screen: () => ({
      file: cells(
        'data',
        fileSparklinesNow(f.state, 'data').flatMap((group) => group.cells),
      ),
      visuals: journal.visualAdds.map((one) => [place(one), ...reads(refsOf(one.chart?.series))]),
    }),
    saved: () => ({
      lines: toSaveSparklineAdds(journal)
        .flatMap((group) => cells(group.sheetId, group.cells))
        .sort(),
      visuals: toSaveVisualAdds(journal).map((one) => [
        place(one),
        ...reads(refsOf('chart' in one ? one.chart!.series : [])),
      ]),
    }),
    refsOf,
  }
}

const expected = ({ file, lines, visuals }: Model) => {
  const cells = (line: Line) =>
    line.cells.flatMap(({ at, source }) => (at ? [`${textOf(at)} ${textOf(source)}`] : []))
  const placed = visuals.map(({ frame, refs }) => [textOf(frame), ...refs.map(textOf)])
  return {
    screen: { file: cells(file), visuals: placed },
    saved: { lines: lines.flatMap(cells).sort(), visuals: placed },
  }
}

async function run(seed: number, steps: number): Promise<string[]> {
  const { f, command, depth, screen, saved, refsOf } = open()
  const pick = randomBelow(seed)
  const journal = f.state.editJournal
  let model: Model = {
    file: { id: 'file', cells: [{ at: areaOf('data!E4'), source: areaOf('data!A4:C4') }] },
    lines: [],
    visuals: [],
  }
  const states = [model]
  const trail: string[] = []
  const shift = (sheet: string, axis: 'Row' | 'Column', index: number, count: number) =>
    moved(model, linesMoved(sheet, axis, index, count), frameMoved(sheet, axis, index, count))

  /** what a step makes of the model, or null when there is nothing to do it with */
  const edit = async (): Promise<Model | null> => {
    const sheet = pick(4) === 0 ? 'total' : 'data'
    const grid = f.sheet(sheet)
    const [row, count] = [pick(9), 1 + pick(2)]
    // most edits are near what was added last
    const last = journal.visualAdds.at(-1)
    const near = last && pick(2) ? last.anchor.fromRow : row
    switch (pick(12)) {
      case 0:
      case 1:
        trail.push(`insert ${count} above row ${near + 1} of ${sheet}`)
        grid.insertRowsBefore(near, count)
        return shift(sheet, 'Row', near, count)
      case 2:
      case 3:
        trail.push(`delete ${count} at row ${near + 1} of ${sheet}`)
        grid.deleteRows(near, count)
        return shift(sheet, 'Row', near, -count)
      case 4: {
        const column = pick(5)
        const inserts = pick(2) === 0
        trail.push(`${inserts ? 'insert' : 'delete'} column ${column + 1} of ${sheet}`)
        if (inserts) grid.insertColumnsBefore(column, 1)
        else grid.deleteColumns(column, 1)
        return shift(sheet, 'Column', column, inserts ? 1 : -1)
      }
      case 5: {
        // two operations in one step
        trail.push(`delete row ${row + 1} of ${sheet} twice, insert above row 2`)
        await f.runOps([
          { op: 'delete_rows', sheetId: sheet, row: row + 1, count: 1 },
          { op: 'delete_rows', sheetId: sheet, row: row + 1, count: 1 },
          { op: 'insert_rows', sheetId: sheet, row: 2, count: 1 },
        ])
        const parts: [number, number][] = [
          [row, -1],
          [row, -1],
          [1, 1],
        ]
        const was = model
        for (const [index, by] of parts) model = shift(sheet, 'Row', index, by)
        const next = model
        model = was
        return next
      }
      case 6: {
        const target = pick(3) === 0 ? (sheet === 'data' ? 'total' : 'data') : sheet
        const own = model.lines.flatMap(({ cells }) => cells.flatMap(({ at }) => (at ? [at] : [])))
        const one = pick(2) ? own[pick(own.length || 1)] : undefined
        const from: Area = one ?? {
          sheet,
          startRow: row,
          endRow: row,
          startColumn: 0,
          endColumn: 9,
        }
        const startRow = pick(14)
        const startColumn = one ? pick(8) : 0
        const to: Area = {
          sheet: target,
          startRow,
          endRow: startRow,
          startColumn,
          endColumn: startColumn + from.endColumn - from.startColumn,
        }
        const next = cut(model, from, to)
        if (!next) return null
        trail.push(`cut ${textOf(from)} to ${textOf(to)}`)
        const range = ({ sheet: _, ...cells }: Area) => ({ ...cells })
        await command('sheet.command.move-range', {
          // as Paste sends it
          subUnitId: undefined,
          fromRange: range(from),
          toRange: range(to),
          fromSubUnitId: from.sheet,
          toSubUnitId: to.sheet,
        })
        return next
      }
      case 7: {
        trail.push(`sort rows ${row + 1} to ${row + 3} of ${sheet}`)
        const range = { startRow: row, endRow: row + 2, startColumn: 0, endColumn: 9 }
        const order = { [row]: row + 2, [row + 1]: row, [row + 2]: row + 1 }
        await command('sheet.command.reorder-range', { subUnitId: sheet, range, order })
        return model
      }
      case 8:
      case 9: {
        trail.push(`add a sparkline of ${sheet} rows ${near + 1} to ${near + count}`)
        f.select(`B${near + 1}:D${near + count}`, sheet)
        await f.run('sparkline:line')
        const { id, cells } = journal.sparklineAdds.at(-1)!
        const line = {
          id,
          cells: cells.map(({ cell, sourceRef }) => ({
            at: areaOf(`${sheet}!${cell}`),
            source: areaOf(sourceRef),
          })),
        }
        return { ...model, lines: [...model.lines, line] }
      }
      case 10: {
        const chart = pick(2) === 0
        trail.push(`add a ${chart ? 'chart' : 'picture'} at row ${near + 1} of ${sheet}`)
        const anchorCell = `G${near + 1}`
        if (chart) {
          const dataRange = `B${near + 1}:D${near + 3}`
          const had = journal.visualAdds.length
          await f.runOps([
            { op: 'add_chart', sheetId: sheet, chartType: 'line', dataRange, anchorCell },
          ])
          // refused where the rows are blank by now
          if (journal.visualAdds.length === had) return null
        } else
          insertAiImageVisual(
            f.appContext().visualContext(),
            f.runtime,
            f.state,
            { op: 'add_image', sheetId: sheet, path: 'a.png', anchorCell },
            { dataUrl: PIXEL, mediaType: 'image/png', width: 100, height: 60 },
          )
        const { id, anchor, chart: made } = journal.visualAdds.at(-1)!
        const refs = refsOf(made?.series).map((ref) => (ref === undefined ? null : areaOf(ref)))
        const frame = {
          sheet,
          startRow: anchor.fromRow,
          endRow: anchor.toRow,
          startColumn: anchor.fromColumn,
          endColumn: anchor.toColumn,
        }
        return { ...model, visuals: [...model.visuals, { id, frame, refs }] }
      }
      default: {
        const visual = model.visuals[pick(model.visuals.length || 1)]
        if (!visual) return null
        const { id, frame } = visual
        const others = model.visuals.filter((one) => one !== visual)
        if (pick(2)) {
          trail.push(`remove the object at row ${frame.startRow + 1}`)
          applyShapeEdit(f.visuals, id, { remove: true })
          return { ...model, visuals: others }
        }
        trail.push(`drag the object at row ${frame.startRow + 1} two rows down`)
        const { anchor } = journal.visualAdds.find((one) => one.id === id)!
        const changed = { ...anchor, fromRow: anchor.fromRow + 2, toRow: anchor.toRow + 2 }
        applyShapeEdit(f.visuals, id, { anchor: changed })
        const down = { ...frame, startRow: frame.startRow + 2, endRow: frame.endRow + 2 }
        const visuals = model.visuals.map((one) => (one === visual ? { ...one, frame: down } : one))
        return { ...model, visuals }
      }
    }
  }

  const check = () => {
    // an Undo of a removal puts the object at the end
    const sorted = <T extends { visuals: string[][] }>(state: T) => ({
      ...state,
      visuals: [...state.visuals].sort((a, b) => (a.join() < b.join() ? -1 : 1)),
    })
    const wanted = expected(model)
    const pairs = [
      [sorted(screen()), sorted(wanted.screen)],
      [sorted(saved()), sorted(wanted.saved)],
    ].map((pair) => pair.map((state) => JSON.stringify(state)))
    const wrong = pairs.find(([has, wants]) => has !== wants)
    if (wrong)
      return [`seed ${seed}: ${trail.join('; ')}\n  has   ${wrong[0]}\n  wants ${wrong[1]}`]
    return []
  }

  for (let step = 0; step < steps; step += 1) {
    const at = depth()
    const roll = pick(10)
    if (roll < 3 && at > 0) {
      trail.push('undo')
      await command('univer.command.undo')
      model = states[at - 1]!
    } else if (roll < 5 && states.length > at + 1) {
      trail.push('redo')
      await command('univer.command.redo')
      model = states[at + 1]!
    } else {
      const next = await edit()
      if (!next) continue
      await settle()
      if (depth() !== at + 1) return [`seed ${seed}: ${trail.join('; ')} made no step`]
      model = next
      states.length = at + 1
      states.push(model)
    }
    await settle()
    const wrong = check()
    if (wrong.length) return wrong
  }
  while (depth() > 0) {
    trail.push('undo')
    model = states[depth() - 1]!
    await command('univer.command.undo')
    await settle()
    const wrong = check()
    if (wrong.length) return wrong
  }
  return []
}

it('expired Undo steps release moved sparklines', async () => {
  const { f, depth, command, saved } = open()
  f.select('B3:D3')
  await f.run('sparkline:line')
  await settle()
  for (let i = 0; i < 5; i++) f.sheet().insertRowsBefore(1, 1)
  const before = saved().lines
  expect(before).toHaveLength(1)
  for (let i = 0; i < 100; i++) f.sheet().insertRowsBefore(1, 1)
  await settle()
  expect(depth()).toBe(100)
  expect(f.state.editJournal.lineMoves.size).toBe(depth())
  for (let i = 0; i < 100; i++) await command('univer.command.undo')
  expect(saved().lines).toEqual(before)
})

it.each(['line', 'chart', 'picture'])(
  'a %s in an inserted row comes back when the row is deleted by hand, undone and redone',
  async (kind) => {
    const { f, command, screen, saved } = open()
    const now = () => JSON.stringify([screen(), saved()])
    const undo = async () => {
      await command('univer.command.undo')
      await settle()
    }
    const redo = async () => {
      await command('univer.command.redo')
      await settle()
    }
    f.sheet().insertRowsBefore(2, 1)
    f.sheet()
      .getRange('B3:D3')
      .setValues([[1, 2, 3]])
    f.select('B3:D3')
    if (kind === 'line') await f.run('sparkline:line')
    else if (kind === 'chart')
      await f.runOps([
        {
          op: 'add_chart',
          sheetId: 'data',
          chartType: 'line',
          dataRange: 'B3:D5',
          anchorCell: 'G3',
        },
      ])
    else
      insertAiImageVisual(
        f.appContext().visualContext(),
        f.runtime,
        f.state,
        { op: 'add_image', sheetId: 'data', path: 'a.png', anchorCell: 'G3' },
        { dataUrl: PIXEL, mediaType: 'image/png', width: 100, height: 60 },
      )
    await settle()
    const before = now()
    f.sheet().deleteRows(2, 1)
    await settle()
    const after = now()
    expect(after).not.toBe(before)
    for (let round = 0; round < 2; round += 1) {
      await undo()
      expect(now()).toBe(before)
      await redo()
      expect(now()).toBe(after)
    }
    await undo()
    // a new name and its Undo may leave the references without their quotes
    await redo()
    f.sheet().setName('Two words')
    await settle()
    await undo()
    await undo()
    expect(now()).toBe(before)
  },
)

const SEEDS = Number(process.env.ADDED_SEEDS ?? 16)
const FIRST = Number(process.env.ADDED_FIRST ?? 1)
it('random edits, undone and redone: added objects stand where the model has them', async () => {
  const failures: string[] = []
  for (let seed = FIRST; seed < FIRST + SEEDS; seed += 1) {
    failures.push(...(await run(seed, 18)))
    dispose()
  }
  if (failures.length) throw new Error(`${failures.length} of ${SEEDS}\n${failures.join('\n')}`)
  expect(failures).toEqual([])
}, 600_000)
