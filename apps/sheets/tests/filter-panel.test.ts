// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Filters: Univer's own filter panel over a column whose
// criterion in the file it has no form for. It shows every value ticked.
import { ICommandService, IContextService, type IAccessor } from '@univerjs/core'
import { CloseFilterPanelOperation, OpenFilterPanelOperation } from '@univerjs/preset-sheets-filter'
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { keepFileCriteria } from '../src/renderer/filter-panel'
import { editWorkbook, madeWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'

// jsdom has none, and the panel's icons ask for it on import
vi.hoisted(() => (globalThis.Path2D ??= class {} as never))

type ByValuesModel = {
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
/** The panel of a column, as a click on its button opens it. */
let panel: (col: number) => Promise<ByValuesModel>
beforeEach(async () => {
  f = await editWorkbook(client, madeWorkbook(filter(TOP + LISTED)), 0, { rows: true })
  const injector = f.runtime.univer.__getInjector()
  // the plugin with the panel needs a page around it; its service does not
  let Service: (new () => { filterByModel: ByValuesModel }) | undefined
  const find = (name: never) => {
    if ('setupCol' in ((name as { prototype?: object }).prototype ?? {})) Service = name
    return { getContextValue: () => false }
  }
  void CloseFilterPanelOperation.handler({ get: find } as unknown as IAccessor, {})
  injector.add([Service!] as never)
  injector.get(ICommandService).registerCommand(OpenFilterPanelOperation)
  keepFileCriteria(injector)
  panel = async (col) => {
    expect(await f.command(OpenFilterPanelOperation.id, { col })).toBe(true)
    expect(injector.get(IContextService).getContextValue('FILTER_PANEL_OPENED')).toBe(true)
    return injector.get(Service!).filterByModel
  }
})
afterEach(() => f.dispose())

const saved = async () =>
  /<autoFilter\b.*<\/autoFilter>/.exec((await f.saved()).parts['xl/worksheets/sheet1.xml']!)?.[0]

it('OK without a change keeps a top 10 of the file, Clear takes it away', async () => {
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
  // the panel offers only values of rows the other columns show
  await (await panel(1)).clear()
  const model = await panel(0)
  model.onFilterOnly(['90'])
  await model.apply()
  expect(await saved()).toBe(
    filter(`<filterColumn colId="0"><filters><filter val="90"/></filters></filterColumn>`),
  )
})
