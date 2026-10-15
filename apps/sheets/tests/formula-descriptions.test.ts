// SPDX-License-Identifier: Apache-2.0
import { LocaleService, LocaleType, LogLevel, Univer, UniverInstanceType } from '@univerjs/core'
import { UniverFormulaEnginePlugin } from '@univerjs/engine-formula'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import { IDescriptionService, UniverSheetsFormulaPlugin } from '@univerjs/sheets-formula'
import { expect, it } from 'vitest'
import { ensureFormulaDescriptions } from '../src/renderer/formula-descriptions'
import { applyUniverLocale } from '../src/renderer/univer-locales'
import type { UniverRuntime } from '../src/renderer/univer-state'

it('formula descriptions load on demand and follow every UI language', async () => {
  const univer = new Univer({ logLevel: LogLevel.SILENT, locale: LocaleType.EN_US, locales: {} })
  univer.registerPlugin(UniverFormulaEnginePlugin)
  univer.registerPlugin(UniverSheetsPlugin)
  univer.registerPlugin(UniverSheetsFormulaPlugin)
  univer.createUnit(UniverInstanceType.UNIVER_SHEET, {})
  const runtime = { univer } as UniverRuntime
  const descriptions = univer.__getInjector().get(IDescriptionService)
  const locale = univer.__getInjector().get(LocaleService)
  try {
    expect(descriptions.getFunctionInfo('SUM')?.description).toContain('sheets-formula.')
    await ensureFormulaDescriptions(runtime)
    const english = descriptions.getFunctionInfo('SUM')!.description
    expect(english).not.toContain('sheets-formula.')
    for (const lang of [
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
    ]) {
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
    }
  } finally {
    univer.dispose()
  }
}, 30_000)
