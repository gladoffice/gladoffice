// SPDX-License-Identifier: Apache-2.0
import { LocaleService, LocaleType, LogLevel, Univer, UniverInstanceType } from '@univerjs/core'
import { UniverFormulaEnginePlugin } from '@univerjs/engine-formula'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import { IDescriptionService, UniverSheetsFormulaPlugin } from '@univerjs/sheets-formula'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ensureFormulaDescriptions } from '../src/renderer/formula-descriptions'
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
