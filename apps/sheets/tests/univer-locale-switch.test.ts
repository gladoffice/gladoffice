// SPDX-License-Identifier: Apache-2.0
// Univer's own panels follow a live language switch (univer-locales.ts): to a language
// with packs, back to English, and to a language Univer has no pack for (English).
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { LocaleService, LocaleType, LogLevel, Univer, type ILocales } from '@univerjs/core'
import { LANGS } from '@gladoffice/i18n'
import { describe, expect, it } from 'vitest'
import { applyUniverLocale, sheetsUniverLocale } from '../src/renderer/univer-locales'
import { loadSheetsStrings, translateSheets } from '../src/renderer/i18n/strings'
import type { UniverRuntime } from '../src/renderer/univer-state'

const PRESETS = [
  'core',
  'conditional-formatting',
  'data-validation',
  'drawing',
  'filter',
  'find-replace',
  'note',
  'sort',
  'table',
] as const

// the English packs createUniver boots with (univer-mount.ts), the full core preset included
async function englishLocales(): Promise<ILocales> {
  const packs = await Promise.all(
    PRESETS.map((name) => import(`@univerjs/preset-sheets-${name}/locales/en-US`)),
  )
  return {
    [LocaleType.EN_US]: sheetsUniverLocale(
      packs.map((mod) => mod.default),
      'en',
    ),
  } as unknown as ILocales
}

function runtime(locales: ILocales = {} as ILocales) {
  const univer = new Univer({ logLevel: LogLevel.SILENT, locale: LocaleType.EN_US, locales })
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

  it('the progress of a long calculation has a label in every language', async () => {
    const source = readFileSync(
      createRequire(import.meta.url).resolve('@univerjs/sheets-formula'),
      'utf8',
    )
    const keys = [...new Set(source.match(/sheets-formula\.progress\.[\w-]+/g))]
    expect(keys).toHaveLength(5)
    const { rt, locale } = runtime(await englishLocales())
    for (const key of keys) expect(locale.t(key)).toBe('Calculation')
    for (const lang of LANGS) {
      await applyUniverLocale(rt, lang)
      for (const key of keys)
        expect(locale.t(key), lang).toBe(translateSheets(lang, 'appGroupCalculation'))
    }
  })

  it('explains a number stored as text in the app language', async () => {
    const { rt, locale } = runtime()
    await applyUniverLocale(rt, 'zh')
    expect(locale.t('sheets-ui.info.forceStringInfo')).toBe(
      translateSheets('zh', 'appNumberStoredAsTextNote'),
    )
  })
})

function namesUniver(value: unknown, path: string, out: string[]): string[] {
  if (typeof value === 'string') {
    if (/\bUniver\b/.test(value)) out.push(`${path}: ${value.slice(0, 80)}`)
  } else if (value && typeof value === 'object') {
    for (const [key, inner] of Object.entries(value)) namesUniver(inner, `${path}.${key}`, out)
  }
  return out
}

describe('Univer UI wording in every app language', () => {
  it('no Univer string names Univer in any language', async () => {
    const { rt, locale } = runtime(await englishLocales())
    const found: string[] = []
    for (const lang of LANGS) {
      await applyUniverLocale(rt, lang)
      namesUniver(locale.getLocales(), lang, found)
    }
    expect(found).toEqual([])
  }, 60_000)

  it("Univer's clipboard note, Name Manager title and Advanced options come from the Sheets dictionaries", async () => {
    const { rt, locale } = runtime(await englishLocales())
    expect(locale.t('ui.clipboard.authentication.content')).toBe(
      'Please allow GladOffice to access your clipboard.',
    )
    expect(locale.t('sheets-ui.definedName.managerTitle')).toBe('Name Manager')
    expect(locale.t('sheets-data-validation-ui.panel.options')).toBe('Advanced options')
    for (const lang of LANGS) {
      await loadSheetsStrings(lang)
      await applyUniverLocale(rt, lang)
      expect([
        locale.t('ui.clipboard.authentication.content'),
        locale.t('sheets-ui.definedName.managerTitle'),
        locale.t('sheets-data-validation-ui.panel.options'),
      ]).toEqual([
        translateSheets(lang, 'appClipboardAccess'),
        translateSheets(lang, 'appNameManager'),
        translateSheets(lang, 'appAdvancedOptions'),
      ])
    }
  }, 60_000)
})
