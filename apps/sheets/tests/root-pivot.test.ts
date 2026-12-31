// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Relationships: a PivotTable whose parts lie at the package
// root is found by its relationships, as one in xl/pivotTables is.
import { applyTableGrowth } from '@gladoffice/xlsx-gateway/glad/table-growth'
import { parsePivotDefinition } from '@gladoffice/xlsx-gateway/gateway/xlsx-pivot'
import {
  relsPathFor,
  resolveChartPivotSource,
  type MutablePackage,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-drawing-add'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { strToU8, zipSync } from 'fflate'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { handleRefreshPivot, type PivotActionContext } from '../src/renderer/pivot-actions'
import { sheetPivots } from '../src/renderer/sheet-pivots'
import { editWorkbook, madeWorkbook, textParts } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'
import { settle } from './ribbon-ops-harness'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())

const MOVED = [
  ['xl/pivotTables/pivotTable1.xml', 'pivot.xml'],
  ['xl/pivotCache/pivotCacheDefinition1.xml', 'cache.xml'],
  ['xl/pivotCache/pivotCacheRecords1.xml', 'records.xml'],
] as const

/** Sum of Sales by Region at F1 of its source's sheet, its three parts at the package root */
let files: Record<string, string>
beforeAll(async () => {
  const f = await editWorkbook(client, madeWorkbook())
  f.worksheet.getRange('A1:B3').setValues([
    ['Region', 'Sales'],
    ['East', 1],
    ['West', 4],
  ])
  await f.runOps([
    {
      op: 'add_pivot',
      sheetId: 'data',
      sourceRange: 'A1:B3',
      targetCell: 'F1',
      rowFields: ['Region'],
      values: [{ field: 'Sales', agg: 'sum' }],
    },
  ])
  await settle()
  files = textParts((await f.saved()).bytes)
  f.dispose()
  for (const [from, to] of MOVED) {
    files[to] = files[from]!
    delete files[from]
    const rels = files[relsPathFor(from)]
    if (rels !== undefined) files[relsPathFor(to)] = rels
    delete files[relsPathFor(from)]
    const target = new RegExp(`Target="[^"]*${from.split('/').at(-1)!}"`)
    for (const name of Object.keys(files)) {
      if (name.endsWith('.rels')) files[name] = files[name]!.replace(target, `Target="/${to}"`)
      if (name === '[Content_Types].xml') files[name] = files[name]!.replace(from, to)
    }
  }
})

const zipped = () =>
  zipSync(Object.fromEntries(Object.entries(files).map(([name, xml]) => [name, strToU8(xml)])))

/** the parts as the save planner's package gives them */
const pack = (parts: Record<string, string>) =>
  ({
    paths: async () => Object.keys(parts),
    has: async (path: string) => path in parts,
    readText: async (path: string) => parts[path]!,
    write: (path: string, xml: string) => void (parts[path] = xml),
    remove: (path: string) => void delete parts[path],
  }) as unknown as MutablePackage

it('a PivotTable at the package root is refreshed and saved', async () => {
  const f = await editWorkbook(client, zipped())
  const [found] = sheetPivots(f.state, 'data')
  expect([found!.path, found!.cachePath]).toEqual(['pivot.xml', 'cache.xml'])
  f.state.pivotDefinitions.set(
    'pivot.xml',
    parsePivotDefinition(files['pivot.xml']!, files['cache.xml']!),
  )
  f.worksheet.getRange('A3:B3').setValues([['North', 7]])
  f.select('F2')
  const ctx = {
    univerRef: f.refs.univerRef,
    lazyWorkbookRef: f.refs.lazyWorkbookRef,
    pivotEditContextRef: { current: null },
    slicers: [],
    setSlicers: () => {},
    timelines: [],
    setTimelines: () => {},
    openFieldPicker: () => {},
    setMessage: () => {},
    setPendingEdits: () => {},
  } as unknown as PivotActionContext
  expect(handleRefreshPivot(ctx)).toBeNull()
  const { parts } = await f.saved()
  f.dispose()
  expect(parts['cache.xml']).toContain('refreshOnLoad="1"')
  expect(parts['cache.xml']).toContain('North')
})

it('a chart on a PivotTable at the package root stays bound to it', async () => {
  const chart = { pivotTablePath: 'pivot.xml' } as Parameters<typeof resolveChartPivotSource>[2]
  const bound = await resolveChartPivotSource(pack({ ...files }), 'Data', chart)
  expect(bound).toMatchObject({ pivotSourceName: expect.stringMatching(/^\[\]Data!./) })
})

it('a table that a PivotTable at the package root reads is not removed', async () => {
  const parts: Record<string, string> = {
    ...files,
    'cache.xml': files['cache.xml']!.replace(
      /<worksheetSource\b[^>]*>/,
      '<worksheetSource name="Sales"/>',
    ),
    'xl/tables/table1.xml':
      '<table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="1" name="Sales" displayName="Sales" ref="A1:B3"><tableColumns count="2"><tableColumn id="1" name="Region"/><tableColumn id="2" name="Sales"/></tableColumns></table>',
  }
  const sheet = 'xl/worksheets/sheet1.xml'
  parts[sheet] = parts[sheet]!.replace(
    '</worksheet>',
    '<tableParts count="1"><tablePart r:id="rT"/></tableParts></worksheet>',
  )
  parts[relsPathFor(sheet)] = parts[relsPathFor(sheet)]!.replace(
    '</Relationships>',
    '<Relationship Id="rT" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/table" Target="../tables/table1.xml"/></Relationships>',
  )
  const removal = applyTableGrowth(
    pack(parts),
    [{ sheetName: 'Data', name: 'Sales', remove: true }],
    async () => sheet,
    new Set(),
  )
  await expect(removal).rejects.toThrow('A pivot table reads table "Sales"')
})
