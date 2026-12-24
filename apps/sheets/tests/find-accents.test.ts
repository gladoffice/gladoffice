// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Univer's own find model, of the cells already loaded, behind the app's bridge
// (docs/spec/editors/spreadsheet-screen.md, Find and accents).
import {
  IUniverInstanceService,
  LocaleType,
  LogLevel,
  Univer,
  type ICellData,
  type IRange,
} from '@univerjs/core'
import { FUniver } from '@univerjs/core/lib/facade'
import { FindBy, type IFindMatch, type IFindReplaceProvider } from '@univerjs/find-replace'
import { UniverRenderEnginePlugin } from '@univerjs/engine-render'
import { SheetsFindReplaceController } from '@univerjs/preset-sheets-find-replace'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import '@univerjs/sheets/facade'
import { EMPTY } from 'rxjs'
import { afterEach, expect, it } from 'vitest'
import { installLazyFindBridge } from '../src/renderer/lazy-find'

const univers: Univer[] = []
afterEach(() => univers.splice(0).forEach((univer) => univer.dispose()))

const ACCENT = 'e\u0301'

interface Model {
  _query: object
  _findInRange(
    sheet: unknown,
    query: object,
    range: IRange,
    unit: string,
  ): { results: IFindMatch[] }
  _getReplacedCellData(match: IFindMatch, sheet: unknown, ...rest: unknown[]): ICellData
}

/** Searches column A of a live sheet and replaces what is found; one text or cell a row. */
async function replaceIn(cells: ICellData[], findString: string, to: string, options = {}) {
  const univer = new Univer({ logLevel: LogLevel.SILENT, locale: LocaleType.EN_US, locales: {} })
  univers.push(univer)
  univer.registerPlugin(UniverRenderEnginePlugin)
  univer.registerPlugin(UniverSheetsPlugin)
  const workbook = FUniver.newAPI(univer).createWorkbook({
    id: 'book',
    sheetOrder: ['s'],
    sheets: { s: { id: 's', cellData: Object.fromEntries(cells.map((c, r) => [r, { 0: c }])) } },
  })
  const instances = univer.__getInjector().get(IUniverInstanceService)
  instances.focusUnit('book')

  // the model class is private; the provider makes it through its injector
  let query: { findBy: string; findString: string; caseSensitive: boolean } | undefined
  const injector = {
    createInstance: (ctor: new (...args: unknown[]) => object) => {
      if ('_findInRange' in ctor.prototype)
        return Object.assign(Object.create(ctor.prototype) as object, {
          start(parsed: typeof query) {
            query = parsed
            Object.assign(this, { _query: parsed })
          },
          dispose() {},
        })
      return new ctor(instances, { getRenderById: () => ({ with: () => ({}) }) }, injector)
    },
  }
  const providers = new Set<IFindReplaceProvider>()
  const service = {
    getProviders: () => providers,
    registerFindReplaceProvider(provider: IFindReplaceProvider) {
      providers.add(provider)
      return { dispose: () => providers.delete(provider) }
    },
  }
  const Controller = SheetsFindReplaceController as unknown as new (...args: unknown[]) => object
  new Controller(injector, {}, { subscribeContextValue$: () => EMPTY }, service, {
    registerCommand: () => ({ dispose() {} }),
  })
  const bridge = installLazyFindBridge({
    runtime: { univer: { __getInjector: () => ({ get: () => service }) } },
    lazyWorkbookRef: { current: null },
    setMessage: () => {},
  } as never)
  const [provider] = providers
  const [found] = await provider!.find({
    findString,
    findBy: FindBy.VALUE,
    findDirection: 'row',
    findScope: 'subunit',
    caseSensitive: false,
    matchesTheWholeCell: false,
    replaceRevealed: true,
    ...options,
  } as never)
  bridge.dispose()
  const model = found as unknown as Model
  const sheet = workbook.getActiveSheet().getSheet()
  const all = { startRow: 0, endRow: cells.length - 1, startColumn: 0, endColumn: 0 }
  const rows: Record<number, unknown> = {}
  for (const match of model._findInRange(sheet, query!, all, 'book').results) {
    const { startRow } = (match as unknown as { range: { range: IRange } }).range.range
    const cell = model._getReplacedCellData(
      match,
      sheet,
      query!.findBy === FindBy.FORMULA,
      query!.findString,
      to,
      query!.caseSensitive ? 'g' : 'ig',
    )
    rows[startRow] = cell.p ? cell.p.body!.dataStream : (cell.f ?? cell.v)
  }
  return rows
}

it('Univer finds and replaces an accent stored as its own character', async () => {
  const cells = [
    { v: `Caf${ACCENT} cafe` },
    { v: 'CAF\u00c9' },
    { v: 'cafe' },
    { p: { id: 'd', documentStyle: {}, body: { dataStream: `un caf${ACCENT} noir\r\n` } } },
  ] as ICellData[]
  for (const typed of ['caf\u00e9', `caf${ACCENT}`]) {
    expect(await replaceIn(cells, typed, 'th\u00e9')).toEqual({
      0: 'th\u00e9 cafe',
      1: 'th\u00e9',
      3: 'un th\u00e9 noir\r\n',
    })
  }
  // a new text that holds the old one
  expect(await replaceIn(cells.slice(3), 'noir', 'noir noir')).toEqual({
    0: `un caf${ACCENT} noir noir\r\n`,
  })
  // the letter alone is not found inside the accented one, nor taken from it
  expect(await replaceIn(cells, 'cafe', 'tea')).toEqual({ 0: `Caf${ACCENT} tea`, 2: 'tea' })
  const whole = { matchesTheWholeCell: true, caseSensitive: true }
  expect(await replaceIn([{ v: `Caf${ACCENT}` }], 'Caf\u00e9', 'x', whole)).toEqual({ 0: 'x' })
  expect(
    await replaceIn([{ f: `="${ACCENT}"&"e"`, v: 'x' }], '\u00e9', 'a', { findBy: FindBy.FORMULA }),
  ).toEqual({ 0: '="a"&"e"' })
})
