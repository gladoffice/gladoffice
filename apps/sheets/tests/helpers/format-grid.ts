// SPDX-License-Identifier: Apache-2.0
// Conditional formats in a grid without a canvas: Univer's own code that changes the ranges of
// a rule (cells that move, paste, fill, the format painter, clear), and what the grid paints.
// Needs jsdom.
import {
  ICommandService,
  IUndoRedoService,
  IUniverInstanceService,
  type IMutationInfo,
  type IRange,
} from '@univerjs/core'
import {
  ConditionalFormattingRuleModel,
  ConditionalFormattingService,
  ConditionalFormattingViewModel,
  UniverSheetsConditionalFormattingUIPlugin,
} from '@univerjs/preset-sheets-conditional-formatting'
import { SheetsSelectionsService } from '@univerjs/sheets'
import { blankXlsxBuffer } from '@gladoffice/xlsx-gateway/glad/csv-import'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { settleConditionalFormats } from '../../src/renderer/cf-settle'
import type { UniverRuntime } from '../../src/renderer/univer-state'
import type { liveWorkbook } from './live-workbook'

type AnyClass = new (...args: unknown[]) => object
type Live = Awaited<ReturnType<typeof liveWorkbook>>
interface PainterHook {
  onStatusChange(status: number): void
  onApply(
    unitId: string,
    subUnitId: string,
    target: IRange,
  ): { redos: IMutationInfo[]; undos: IMutationInfo[] }
}

/** The controllers of Univer's plugin, which exports only one of them. */
const controllers = new Map<string, AnyClass>()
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

/** The formats of a saved sheet, as its XML has them. */
export const savedFormats = (bytes: Uint8Array, sheet = FIRST): string[] =>
  strFromU8(unzipSync(bytes)[sheet]!).match(
    /<conditionalFormatting\b[\s\S]*?<\/conditionalFormatting>/g,
  ) ?? []
