// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Filters: Univer's own filter panel over a file's criteria.
// A criterion it has no form for shows every value ticked.
import { ICommandService, IContextService, IUndoRedoService, type IAccessor } from '@univerjs/core'
import { CloseFilterPanelOperation, OpenFilterPanelOperation } from '@univerjs/preset-sheets-filter'
import { afterAll, afterEach, expect, it, vi } from 'vitest'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { keepFileCriteria } from '../src/renderer/filter-panel'
import { editWorkbook, hiding, madeWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'

// jsdom has none, and the panel's icons ask for it on import
vi.hoisted(() => (globalThis.Path2D ??= class {} as never))

type PanelModel = {
  filterConditionFormParams: object
  apply(): Promise<boolean>
  clear(): Promise<boolean>
  onCheckAllToggled(checked: boolean): void
  onFilterOnly(keys: string[]): void
}

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())

const TOP = '<filterColumn colId="0"><top10 val="4" filterVal="70"/></filterColumn>'
const LISTED = '<filterColumn colId="1"><filters><filter val="91"/></filters></filterColumn>'
const filter = (inside: string) => `<autoFilter ref="A1:D10">${inside}</autoFilter>`

let f: Awaited<ReturnType<typeof editWorkbook>>
async function open(bytes: Uint8Array) {
  f = await editWorkbook(client, bytes, 0, { rows: true })
  const injector = f.runtime.univer.__getInjector()
  // the plugin with the panel needs a page around it; its service does not
  let Service: (new () => { filterByModel: PanelModel }) | undefined
  const find = (name: never) => {
    if ('setupCol' in ((name as { prototype?: object }).prototype ?? {})) Service = name
    return { getContextValue: () => false }
  }
  void CloseFilterPanelOperation.handler({ get: find } as unknown as IAccessor, {})
  injector.add([Service!] as never)
  injector.get(ICommandService).registerCommand(OpenFilterPanelOperation)
  keepFileCriteria(injector)
  /** The panel of a column, as a click on its button opens it. */
  return async (col: number) => {
    expect(await f.command(OpenFilterPanelOperation.id, { col })).toBe(true)
    expect(injector.get(IContextService).getContextValue('FILTER_PANEL_OPENED')).toBe(true)
    return injector.get(Service!).filterByModel
  }
}
afterEach(() => f.dispose())

const saved = async () =>
  /<autoFilter\b.*<\/autoFilter>/.exec((await f.saved()).parts['xl/worksheets/sheet1.xml']!)?.[0]

it('OK without a change keeps a top 10 of the file, Clear takes it away', async () => {
  const panel = await open(madeWorkbook(filter(TOP + LISTED)))
  const model = await panel(0)
  expect(await model.apply()).toBe(true)
  // another column is changed, so that there is something to save
  const other = await panel(1)
  other.onCheckAllToggled(true)
  await other.apply()
  expect(await saved()).toBe(filter(TOP))
  await (await panel(0)).clear()
  expect(await saved()).toBeUndefined()
})

it('values chosen in the panel take the place of a top 10 of the file', async () => {
  const panel = await open(madeWorkbook(filter(TOP + LISTED)))
  // the panel offers only values of rows the other columns show
  await (await panel(1)).clear()
  const model = await panel(0)
  model.onFilterOnly(['90'])
  await model.apply()
  expect(await saved()).toBe(
    filter(`<filterColumn colId="0"><filters><filter val="90"/></filters></filterColumn>`),
  )
})

it('OK on an unchanged OR filter keeps its limits, rows and file without an Undo step', async () => {
  const column =
    '<filterColumn colId="0"><customFilters><customFilter operator="greaterThan" val="70"/><customFilter operator="lessThan" val="40"/></customFilters></filterColumn>'
  const bytes = hiding(madeWorkbook(filter(column)), 4, 5, 6, 7)
  const panel = await open(bytes)
  const history = f.runtime.univer.__getInjector().get(IUndoRedoService)
  const before = history.pitchTopUndoElement()
  const model = await panel(0)
  await model.apply()
  expect((await f.saved()).bytes).toEqual(bytes)
  expect(f.worksheet.getFilter()!.getFilteredOutRows()).toEqual([3, 4, 5, 6])
  expect(history.pitchTopUndoElement()).toBe(before)
  expect(model.filterConditionFormParams).toEqual({
    operator1: 'greaterThan',
    val1: '70',
    operator2: 'lessThan',
    val2: '40',
  })
})
