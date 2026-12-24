// SPDX-License-Identifier: Apache-2.0
import {
  DOCS_NORMAL_EDITOR_UNIT_ID_KEY,
  ICommandService,
  LocaleService,
  LocaleType,
  LogLevel,
  Univer,
  UniverInstanceType,
} from '@univerjs/core'
import { RichTextEditingMutation } from '@univerjs/docs'
import { IEditorService } from '@univerjs/docs-ui'
import { UniverFormulaEnginePlugin } from '@univerjs/engine-formula'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import { IDescriptionService, UniverSheetsFormulaPlugin } from '@univerjs/sheets-formula'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  ensureFormulaDescriptions,
  installFormulaDescriptions,
} from '../src/renderer/formula-descriptions'
import { applyUniverLocale } from '../src/renderer/univer-locales'
import type { UniverRuntime } from '../src/renderer/univer-state'

// One runtime switches through every language in order, one test per language: each switch
// imports that language's nine Univer packs, which Vite transforms inside the test, so each
// step gets the whole time limit even on a loaded machine.
describe('formula descriptions load on demand and follow every UI language', () => {
  let univer: Univer
  let runtime: UniverRuntime
  let descriptions: IDescriptionService
  let locale: LocaleService
  let english = ''

  beforeAll(() => {
    univer = new Univer({ logLevel: LogLevel.SILENT, locale: LocaleType.EN_US, locales: {} })
    univer.registerPlugin(UniverFormulaEnginePlugin)
    univer.registerPlugin(UniverSheetsPlugin)
    univer.registerPlugin(UniverSheetsFormulaPlugin)
    univer.createUnit(UniverInstanceType.UNIVER_SHEET, {})
    runtime = { univer } as UniverRuntime
    descriptions = univer.__getInjector().get(IDescriptionService)
    locale = univer.__getInjector().get(LocaleService)
  })
  afterAll(() => univer?.dispose())

  it('the English descriptions load on demand', async () => {
    expect(descriptions.getFunctionInfo('SUM')?.description).toContain('sheets-formula.')
    await ensureFormulaDescriptions(runtime)
    english = descriptions.getFunctionInfo('SUM')!.description
    expect(english).not.toContain('sheets-formula.')
  })

  it.each([
    'zh',
    'zh-TW',
    'ja',
    'ko',
    'fr',
    'de',
    'es',
    'id',
    'ru',
    'ar',
    'pt',
    'it',
    'pl',
    'vi',
    'th',
    'nl',
    'ms',
    'he',
    'hi',
    'cs',
    'en',
  ] as const)('then %s', async (lang) => {
    expect(english).not.toBe('')
    await applyUniverLocale(runtime, lang)
    await ensureFormulaDescriptions(runtime)
    const info = descriptions.getFunctionInfo('SUM')!
    expect(info.description).toBe(locale.t('sheets-formula.functionList.SUM.description'))
    expect(info.description).not.toContain('sheets-formula.')
    expect(info.functionParameter[0]!.name).not.toContain('sheets-formula.')
    expect(descriptions.getSearchListByNameFirstLetter('SUM')[0]!.desc).not.toContain(
      'sheets-formula.',
    )
    if (['th', 'nl', 'ms', 'he', 'hi', 'cs', 'en'].includes(lang))
      expect(info.description).toBe(english)
  })
})

it("a formula in a rule's field loads the descriptions, a selected cell's does not", async () => {
  type Listener = (command: { id: string; params: { unitId: string } }) => void
  let executed: Listener = () => {}
  let languageChanged = () => {}
  const refreshed = vi.fn()
  const load = vi.fn()
  const editor = {
    isFocus: () => true,
    getDocumentData: () => ({ body: { dataStream: '=SU\r\n' } }),
    getSelectionRanges: () => [],
    setSelectionRanges: () => {},
    _input$: { next: refreshed },
  }
  const nothing = { dispose: () => {} }
  const services = new Map<unknown, unknown>([
    [IEditorService, { getEditor: () => editor, getFocusEditor: () => editor }],
    [
      LocaleService,
      {
        load,
        getCurrentLocale: () => LocaleType.FR_FR,
        setLocale: () => {},
        localeChanged$: {
          subscribe: (listener: () => void) => {
            languageChanged = listener
            return { unsubscribe: () => {} }
          },
        },
      },
    ],
    [
      ICommandService,
      {
        onCommandExecuted: (listener: Listener) => {
          executed = listener
          return nothing
        },
      },
    ],
  ])
  const runtime = {
    univer: { __getInjector: () => ({ get: (token: unknown) => services.get(token) }) },
    univerAPI: { Event: {}, addEvent: () => nothing },
  } as unknown as UniverRuntime
  const installed = installFormulaDescriptions(runtime, (message) => expect.fail(message))
  const change = (unitId: string) =>
    executed({ id: RichTextEditingMutation.id, params: { unitId } })

  change(DOCS_NORMAL_EDITOR_UNIT_ID_KEY)
  await vi.dynamicImportSettled()
  expect(load).not.toHaveBeenCalled()
  change('rule-field')
  await vi.waitFor(() => expect(refreshed).toHaveBeenCalledTimes(1))
  expect(load).toHaveBeenCalledTimes(1)
  // the list open in the field follows the language
  languageChanged()
  expect(refreshed).toHaveBeenCalledTimes(2)
  installed.dispose()
})
