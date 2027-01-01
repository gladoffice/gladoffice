// SPDX-License-Identifier: Apache-2.0
// Conditional formats in a grid without a canvas: Univer's own code that changes the ranges of
// a rule (cells that move, paste, fill, the format painter, clear), and what the grid paints.
// Needs jsdom.
import {
  Direction,
  ICommandService,
  IUndoRedoService,
  IUniverInstanceService,
  RANGE_TYPE,
  type IMutationInfo,
  type IRange,
} from '@univerjs/core'
import {
  ConditionalFormattingRuleModel,
  ConditionalFormattingService,
  ConditionalFormattingViewModel,
  UniverSheetsConditionalFormattingUIPlugin,
  type IConditionFormattingRule,
} from '@univerjs/preset-sheets-conditional-formatting'
import { SheetsSelectionsService } from '@univerjs/sheets'
import { applyStructuralOps } from '@gladoffice/xlsx-gateway/gateway/xlsx-structure'
import { moveCells as moveFileCells } from '@gladoffice/xlsx-gateway/glad/move-cells'
import { isCellMove } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import type { StructuralOp } from '@gladoffice/xlsx-gateway/gateway/xlsx-structure'
import { blankXlsxBuffer } from '@gladoffice/xlsx-gateway/glad/csv-import'
import { areasOf, areaText } from '@gladoffice/xlsx-gateway/glad/move-references'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { settleConditionalFormats } from '../../src/renderer/cf-settle'
import { formulaPaste } from '../../src/renderer/shared-formula-journal'
import type { UniverRuntime } from '../../src/renderer/univer-state'
import type { liveWorkbook } from './live-workbook'
import { sheetClipboard } from './sheet-clipboard'

type AnyClass = new (...args: unknown[]) => object
type Live = Awaited<ReturnType<typeof liveWorkbook>>
/** An operation of the save that moves cells. */
export type CellsMoved = Extract<StructuralOp, { index: number } | { kind: 'move-range' }>
type Lines = Exclude<CellsMoved, { kind: 'move-range' | 'move-rows' }>
interface PainterHook {
  onStatusChange(status: number): void
  onApply(
    unitId: string,
    subUnitId: string,
    target: IRange,
  ): { redos: IMutationInfo[]; undos: IMutationInfo[] }
}

/** The controllers of Univer's plugin, which exports only one of them. */
export const controllers = new Map<string, AnyClass>()
;(
  UniverSheetsConditionalFormattingUIPlugin.prototype as unknown as { onStarting(): void }
).onStarting.call({
  _injector: { add: ([item]: [AnyClass]) => controllers.set(item.name, item), has: () => false },
})
const controller = (name: string) => controllers.get(`ConditionalFormatting${name}Controller`)!

/** As the plugin starts them, before a workbook is opened. */
export function installFormatControllers({ univer }: UniverRuntime): void {
  const injector = univer.__getInjector()
  for (const name of ['FormulaRefRange', 'AutoFill', 'Clear'])
    injector.createInstance(controller(name))
}

const services = (live: Live) => {
  const injector = live.runtime.univer.__getInjector()
  return {
    injector,
    rules: injector.get(ConditionalFormattingRuleModel),
    view: injector.get(ConditionalFormattingViewModel),
    books: injector.get(IUniverInstanceService),
  }
}

/** The rules' part of a paste, for a clipboard the test made. */
export function addFormatPaste(live: Live, clipboard: object): void {
  const { injector, rules, view, books } = services(live)
  new (controller('CopyPaste'))(clipboard, rules, injector, view, books)
}

/** The format painter, from the selection to a range: one step of Undo. */
export function paintFormat(live: Live, toSheet: string, target: IRange): void {
  const { injector, rules, view, books } = services(live)
  const selections = injector.get(SheetsSelectionsService)
  let painter: PainterHook | undefined
  const service = { addHook: (hook: PainterHook) => (painter = hook) }
  new (controller('Painter'))(injector, books, service, selections, rules, view)
  painter!.onStatusChange(1)
  const { unitId, subUnitId } = live.at(toSheet)
  const { redos, undos } = painter!.onApply(unitId, subUnitId, target)
  const commands = injector.get(ICommandService)
  for (const { id, params } of redos) commands.syncExecuteCommand(id, params)
  injector
    .get(IUndoRedoService)
    .pushUndoRedo({ unitID: unitId, undoMutations: undos, redoMutations: redos })
}

/** One of all kinds, among the first rows and columns. */
export function anyMove(
  pick: (below: number) => number,
  rows: number,
  columns: number,
): CellsMoved {
  const kind = (
    ['insert-rows', 'insert-cols', 'remove-rows', 'remove-cols', 'move-rows', 'move-range'] as const
  )[pick(6)]!
  if (kind === 'move-range') {
    const [height, width] = [pick(5), pick(3)]
    const area = () => {
      const [startRow, startColumn] = [pick(rows), pick(columns)]
      return { startRow, endRow: startRow + height, startColumn, endColumn: startColumn + width }
    }
    return { kind, from: area(), to: area() }
  }
  const op = { index: pick(kind.endsWith('rows') ? rows : columns), count: 1 + pick(3) }
  return kind === 'move-rows' ? { kind, ...op, before: pick(rows) } : { kind, ...op }
}

/** Does it as the person would; false when the grid refuses. */
export async function moveCells(live: Live, sheet: string, op: CellsMoved): Promise<boolean> {
  if (op.kind === 'move-range') {
    const { startRow, startColumn } = op.to
    if (startRow === op.from.startRow && startColumn === op.from.startColumn) return false
    select(live, sheet, 'A1')
    return live.run('sheet.command.move-range', { fromRange: op.from, toRange: op.to })
  }
  if (op.kind !== 'move-rows') return changeLines(live, sheet, op)
  const { index: startRow, count, before } = op
  if (before >= startRow && before <= startRow + count) return false
  select(live, sheet, 'A1')
  const endColumn = live.sheet(sheet).getSheet().getColumnCount() - 1
  const at = { endColumn, startColumn: 0, rangeType: RANGE_TYPE.ROW }
  const range = { ...at, startRow, endRow: startRow + count - 1 }
  // the drag of a row header names no sheet
  return live.run('sheet.command.move-rows', {
    range,
    fromRange: range,
    toRange: { ...at, startRow: before, endRow: before + count - 1 },
  })
}

/** Inserts or deletes whole lines; false when the grid refuses. */
export async function changeLines(
  live: Live,
  sheet: string,
  { kind, index, count }: Lines,
): Promise<boolean> {
  const [does, lines] = kind.split('-') as [string, string]
  const grid = live.sheet(sheet).getSheet()
  const [start, end] = [index, index + count - 1]
  const [range, rangeType, direction] =
    lines === 'rows'
      ? [
          { startRow: start, endRow: end, startColumn: 0, endColumn: grid.getColumnCount() - 1 },
          RANGE_TYPE.ROW,
          Direction.UP,
        ]
      : [
          { startRow: 0, endRow: grid.getRowCount() - 1, startColumn: start, endColumn: end },
          RANGE_TYPE.COLUMN,
          Direction.LEFT,
        ]
  return live.run(`sheet.command.${does}-${lines.slice(0, -1)}`, {
    ...live.at(sheet),
    range: { ...range, rangeType },
    ...(does === 'insert' ? { direction } : {}),
  })
}

export function select(live: Live, sheet: string, a1: string): void {
  const target = live.sheet(sheet)
  live.runtime.univerAPI.getActiveWorkbook()!.setActiveSheet(target)
  target.getRange(a1).activate()
}

export async function paste(live: Live, sheet: string, from: string, to: string): Promise<boolean> {
  // a deleted rule stays in the view's cache of cells for 100 ms, and would be copied
  await new Promise((done) => setTimeout(done, 150))
  const injector = live.runtime.univer.__getInjector()
  const clipboard = sheetClipboard(injector, () => live.sheet(sheet).getSheet())
  addFormatPaste(live, clipboard)
  clipboard.addClipboardHook!(formulaPaste(live.runtime))
  select(live, sheet, from)
  await clipboard.copy!()
  select(live, sheet, to)
  const cache = clipboard.copyContentCache!() as { getLastCopyId(): string }
  return clipboard.pasteByCopyId!(cache.getLastCopyId()) as Promise<boolean>
}

/** The rules of a sheet in the grid, the first one wins. */
export function gridRules(live: Live, sheet: string): IConditionFormattingRule[] {
  const { unitId, subUnitId } = live.at(sheet)
  return [...(services(live).rules.getSubunitRules(unitId, subUnitId) ?? [])]
}

/** What the rules paint in the first rows and columns of a sheet, by cell. */
export async function painted(
  live: Live,
  sheetName: string,
  rows = 40,
  columns = 16,
): Promise<Record<string, string>> {
  const { injector } = services(live)
  const { unitId, subUnitId } = live.at(sheetName)
  await settleConditionalFormats(live.runtime, unitId, subUnitId)
  await live.settle(400)
  await settleConditionalFormats(live.runtime, unitId, subUnitId)
  const formats = injector.get(ConditionalFormattingService)
  const cells: Record<string, string> = {}
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++) {
      const { style, ...parts } = formats.composeStyle(unitId, subUnitId, row, column) ?? {}
      const look = JSON.stringify({ ...style, ...parts })
      if (look !== '{}') cells[String.fromCharCode(65 + column) + String(row + 1)] = look
    }
  return cells
}

const FIRST = 'xl/worksheets/sheet1.xml'
/** A sheet of cells by address and the rules of their formats; every `dxfId` 0 is bold. */
export async function formatBook(
  cells: Record<string, string | number>,
  formats: string,
  styles = '<dxfs count="1"><dxf><font><b/></font></dxf></dxfs>',
): Promise<Uint8Array> {
  const parts = unzipSync(new Uint8Array(await blankXlsxBuffer()))
  const rows = new Map<number, string>()
  for (const [address, value] of Object.entries(cells)) {
    const row = Number(/\d+/.exec(address)![0])
    const cell =
      typeof value === 'number'
        ? `<c r="${address}"><v>${value}</v></c>`
        : `<c r="${address}" t="inlineStr"><is><t xml:space="preserve">${value}</t></is></c>`
    rows.set(row, (rows.get(row) ?? '') + cell)
  }
  const data = [...rows]
    .sort(([a], [b]) => a - b)
    .map(([row, xml]) => `<row r="${row}">${xml}</row>`)
    .join('')
  const change = (path: string, from: string, to: string) => {
    parts[path] = strToU8(strFromU8(parts[path]!).replace(from, () => to))
  }
  change(FIRST, '<sheetData></sheetData>', `<sheetData>${data}</sheetData>${formats}`)
  change('xl/styles.xml', '</styleSheet>', `${styles}</styleSheet>`)
  return zipSync(parts)
}

/** The rules of a sheet's XML, each with its cells and without its priority. */
export function fileRules(xml: string): string[] {
  const blocks = xml.matchAll(
    /<conditionalFormatting\b[^>]*sqref="([^"]*)"[^>]*>([\s\S]*?)<\/conditionalFormatting>/g,
  )
  const rules = [...blocks].flatMap(([, sqref, body]) =>
    (body!.match(/<cfRule\b[^>]*?(?:\/>|>[\s\S]*?<\/cfRule>)/g) ?? []).map(
      (rule) => `${areasOf(sqref!).map(areaText).sort().join(' ')} ${rule}`,
    ),
  )
  const extended = xml.match(/<x14:conditionalFormatting\b[\s\S]*?<\/x14:conditionalFormatting>/g)
  return [...rules, ...(extended ?? [])]
    .map((rule) => rule.replaceAll(/ priority="\d+"/g, ''))
    .sort()
}

/** The formats of a saved sheet, as its XML has them. */
export const savedFormats = (bytes: Uint8Array, sheet = FIRST): string[] =>
  strFromU8(unzipSync(bytes)[sheet]!).match(
    /<conditionalFormatting\b[\s\S]*?<\/conditionalFormatting>/g,
  ) ?? []

/** A worksheet's XML after the moves, as the save does them. */
export function movedInFile(xml: string, ops: readonly CellsMoved[], sheet: string): string {
  const sheets = new Map([[sheet, xml]])
  for (const op of ops) {
    if (isCellMove(op)) moveFileCells(sheets, sheet, op)
    else sheets.set(sheet, applyStructuralOps(sheets.get(sheet)!, [op], sheet))
  }
  return sheets.get(sheet)!
}
