// SPDX-License-Identifier: Apache-2.0
// Univer's own panels follow a live language switch (univer-locales.ts): to a language
// with packs, back to English, and to a language Univer has no pack for (English).
import { LocaleService, LocaleType, LogLevel, Univer } from '@univerjs/core'
import { describe, expect, it } from 'vitest'
import { applyUniverLocale } from '../src/renderer/univer-locales'
import { translateSheets } from '../src/renderer/i18n/strings'
import type { UniverRuntime } from '../src/renderer/univer-state'

function runtime() {
  const univer = new Univer({ logLevel: LogLevel.SILENT, locale: LocaleType.EN_US, locales: {} })
  const locale = univer.__getInjector().get(LocaleService)
  return { rt: { univer, univerAPI: null } as unknown as UniverRuntime, locale }
}

describe('Univer language follows the app', () => {
  it('switches to Chinese, back to English, and to English for a language without packs', async () => {
    const { rt, locale } = runtime()
    await applyUniverLocale(rt, 'zh')
    expect(locale.getCurrentLocale()).toBe(LocaleType.ZH_CN)
    await applyUniverLocale(rt, 'en')
    expect(locale.getCurrentLocale()).toBe(LocaleType.EN_US)
    await applyUniverLocale(rt, 'zh')
    await applyUniverLocale(rt, 'cs')
    expect(locale.getCurrentLocale()).toBe(LocaleType.EN_US)
  })

  it('a slower pack load never overrides a later switch', async () => {
    const { rt, locale } = runtime()
    const chinese = applyUniverLocale(rt, 'zh')
    await applyUniverLocale(rt, 'en')
    await chinese
    expect(locale.getCurrentLocale()).toBe(LocaleType.EN_US)
  })

  it('explains a number stored as text in the app language', async () => {
    const { rt, locale } = runtime()
    await applyUniverLocale(rt, 'zh')
    expect(locale.t('sheets-ui.info.forceStringInfo')).toBe(
      translateSheets('zh', 'appNumberStoredAsTextNote'),
    )
  })
})
