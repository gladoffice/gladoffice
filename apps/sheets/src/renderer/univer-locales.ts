// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Univer UI locale wiring. createUniver boots with en-US (the packs
 * are needed synchronously); once the runtime exists, the app language picks
 * the matching Univer language packs — every preset ships all 19 — and
 * switches LocaleService, which re-renders the whole Univer React tree
 * (rule-management panels, dialogs, menus). Languages Univer has no pack for
 * (th/nl/ms/he/hi/cs) stay English.
 */
import {
  LocaleService,
  LocaleType,
  mergeLocales,
  type ILanguagePack,
  type ILocales,
} from '@univerjs/core'

import type { Lang } from '@gladoffice/i18n'
import { loadSheetsStrings, translateSheets } from './i18n/strings'
import type { UniverRuntime } from './univer-state'

type LocalePack = Record<string, unknown>

const UNIVER_LOCALES: Record<
  string,
  { type: LocaleType; load(): Promise<{ default: LocalePack }[]> }
> = {
  zh: {
    type: LocaleType.ZH_CN,
    load: () =>
      Promise.all([
        import('@univerjs/preset-sheets-core/locales/zh-CN'),
        import('@univerjs/preset-sheets-conditional-formatting/locales/zh-CN'),
        import('@univerjs/preset-sheets-data-validation/locales/zh-CN'),
        import('@univerjs/preset-sheets-drawing/locales/zh-CN'),
        import('@univerjs/preset-sheets-filter/locales/zh-CN'),
        import('@univerjs/preset-sheets-find-replace/locales/zh-CN'),
        import('@univerjs/preset-sheets-note/locales/zh-CN'),
        import('@univerjs/preset-sheets-sort/locales/zh-CN'),
        import('@univerjs/preset-sheets-table/locales/zh-CN'),
      ]),
  },
  ja: {
    type: LocaleType.JA_JP,
    load: () =>
      Promise.all([
        import('@univerjs/preset-sheets-core/locales/ja-JP'),
        import('@univerjs/preset-sheets-conditional-formatting/locales/ja-JP'),
        import('@univerjs/preset-sheets-data-validation/locales/ja-JP'),
        import('@univerjs/preset-sheets-drawing/locales/ja-JP'),
        import('@univerjs/preset-sheets-filter/locales/ja-JP'),
        import('@univerjs/preset-sheets-find-replace/locales/ja-JP'),
        import('@univerjs/preset-sheets-note/locales/ja-JP'),
        import('@univerjs/preset-sheets-sort/locales/ja-JP'),
        import('@univerjs/preset-sheets-table/locales/ja-JP'),
      ]),
  },
  ko: {
    type: LocaleType.KO_KR,
    load: () =>
      Promise.all([
        import('@univerjs/preset-sheets-core/locales/ko-KR'),
        import('@univerjs/preset-sheets-conditional-formatting/locales/ko-KR'),
        import('@univerjs/preset-sheets-data-validation/locales/ko-KR'),
        import('@univerjs/preset-sheets-drawing/locales/ko-KR'),
        import('@univerjs/preset-sheets-filter/locales/ko-KR'),
        import('@univerjs/preset-sheets-find-replace/locales/ko-KR'),
        import('@univerjs/preset-sheets-note/locales/ko-KR'),
        import('@univerjs/preset-sheets-sort/locales/ko-KR'),
        import('@univerjs/preset-sheets-table/locales/ko-KR'),
      ]),
  },
  fr: {
    type: LocaleType.FR_FR,
    load: () =>
      Promise.all([
        import('@univerjs/preset-sheets-core/locales/fr-FR'),
        import('@univerjs/preset-sheets-conditional-formatting/locales/fr-FR'),
        import('@univerjs/preset-sheets-data-validation/locales/fr-FR'),
        import('@univerjs/preset-sheets-drawing/locales/fr-FR'),
        import('@univerjs/preset-sheets-filter/locales/fr-FR'),
        import('@univerjs/preset-sheets-find-replace/locales/fr-FR'),
        import('@univerjs/preset-sheets-note/locales/fr-FR'),
        import('@univerjs/preset-sheets-sort/locales/fr-FR'),
        import('@univerjs/preset-sheets-table/locales/fr-FR'),
      ]),
  },
  de: {
    type: LocaleType.DE_DE,
    load: () =>
      Promise.all([
        import('@univerjs/preset-sheets-core/locales/de-DE'),
        import('@univerjs/preset-sheets-conditional-formatting/locales/de-DE'),
        import('@univerjs/preset-sheets-data-validation/locales/de-DE'),
        import('@univerjs/preset-sheets-drawing/locales/de-DE'),
        import('@univerjs/preset-sheets-filter/locales/de-DE'),
        import('@univerjs/preset-sheets-find-replace/locales/de-DE'),
        import('@univerjs/preset-sheets-note/locales/de-DE'),
        import('@univerjs/preset-sheets-sort/locales/de-DE'),
        import('@univerjs/preset-sheets-table/locales/de-DE'),
      ]),
  },
  es: {
    type: LocaleType.ES_ES,
    load: () =>
      Promise.all([
        import('@univerjs/preset-sheets-core/locales/es-ES'),
        import('@univerjs/preset-sheets-conditional-formatting/locales/es-ES'),
        import('@univerjs/preset-sheets-data-validation/locales/es-ES'),
        import('@univerjs/preset-sheets-drawing/locales/es-ES'),
        import('@univerjs/preset-sheets-filter/locales/es-ES'),
        import('@univerjs/preset-sheets-find-replace/locales/es-ES'),
        import('@univerjs/preset-sheets-note/locales/es-ES'),
        import('@univerjs/preset-sheets-sort/locales/es-ES'),
        import('@univerjs/preset-sheets-table/locales/es-ES'),
      ]),
  },
  id: {
    type: LocaleType.ID_ID,
    load: () =>
      Promise.all([
        import('@univerjs/preset-sheets-core/locales/id-ID'),
        import('@univerjs/preset-sheets-conditional-formatting/locales/id-ID'),
        import('@univerjs/preset-sheets-data-validation/locales/id-ID'),
        import('@univerjs/preset-sheets-drawing/locales/id-ID'),
        import('@univerjs/preset-sheets-filter/locales/id-ID'),
        import('@univerjs/preset-sheets-find-replace/locales/id-ID'),
        import('@univerjs/preset-sheets-note/locales/id-ID'),
        import('@univerjs/preset-sheets-sort/locales/id-ID'),
        import('@univerjs/preset-sheets-table/locales/id-ID'),
      ]),
  },
  ru: {
    type: LocaleType.RU_RU,
    load: () =>
      Promise.all([
        import('@univerjs/preset-sheets-core/locales/ru-RU'),
        import('@univerjs/preset-sheets-conditional-formatting/locales/ru-RU'),
        import('@univerjs/preset-sheets-data-validation/locales/ru-RU'),
        import('@univerjs/preset-sheets-drawing/locales/ru-RU'),
        import('@univerjs/preset-sheets-filter/locales/ru-RU'),
        import('@univerjs/preset-sheets-find-replace/locales/ru-RU'),
        import('@univerjs/preset-sheets-note/locales/ru-RU'),
        import('@univerjs/preset-sheets-sort/locales/ru-RU'),
        import('@univerjs/preset-sheets-table/locales/ru-RU'),
      ]),
  },
  ar: {
    type: LocaleType.AR_SA,
    load: () =>
      Promise.all([
        import('@univerjs/preset-sheets-core/locales/ar-SA'),
        import('@univerjs/preset-sheets-conditional-formatting/locales/ar-SA'),
        import('@univerjs/preset-sheets-data-validation/locales/ar-SA'),
        import('@univerjs/preset-sheets-drawing/locales/ar-SA'),
        import('@univerjs/preset-sheets-filter/locales/ar-SA'),
        import('@univerjs/preset-sheets-find-replace/locales/ar-SA'),
        import('@univerjs/preset-sheets-note/locales/ar-SA'),
        import('@univerjs/preset-sheets-sort/locales/ar-SA'),
        import('@univerjs/preset-sheets-table/locales/ar-SA'),
      ]),
  },
  pt: {
    type: LocaleType.PT_BR,
    load: () =>
      Promise.all([
        import('@univerjs/preset-sheets-core/locales/pt-BR'),
        import('@univerjs/preset-sheets-conditional-formatting/locales/pt-BR'),
        import('@univerjs/preset-sheets-data-validation/locales/pt-BR'),
        import('@univerjs/preset-sheets-drawing/locales/pt-BR'),
        import('@univerjs/preset-sheets-filter/locales/pt-BR'),
        import('@univerjs/preset-sheets-find-replace/locales/pt-BR'),
        import('@univerjs/preset-sheets-note/locales/pt-BR'),
        import('@univerjs/preset-sheets-sort/locales/pt-BR'),
        import('@univerjs/preset-sheets-table/locales/pt-BR'),
      ]),
  },
  it: {
    type: LocaleType.IT_IT,
    load: () =>
      Promise.all([
        import('@univerjs/preset-sheets-core/locales/it-IT'),
        import('@univerjs/preset-sheets-conditional-formatting/locales/it-IT'),
        import('@univerjs/preset-sheets-data-validation/locales/it-IT'),
        import('@univerjs/preset-sheets-drawing/locales/it-IT'),
        import('@univerjs/preset-sheets-filter/locales/it-IT'),
        import('@univerjs/preset-sheets-find-replace/locales/it-IT'),
        import('@univerjs/preset-sheets-note/locales/it-IT'),
        import('@univerjs/preset-sheets-sort/locales/it-IT'),
        import('@univerjs/preset-sheets-table/locales/it-IT'),
      ]),
  },
  pl: {
    type: LocaleType.PL_PL,
    load: () =>
      Promise.all([
        import('@univerjs/preset-sheets-core/locales/pl-PL'),
        import('@univerjs/preset-sheets-conditional-formatting/locales/pl-PL'),
        import('@univerjs/preset-sheets-data-validation/locales/pl-PL'),
        import('@univerjs/preset-sheets-drawing/locales/pl-PL'),
        import('@univerjs/preset-sheets-filter/locales/pl-PL'),
        import('@univerjs/preset-sheets-find-replace/locales/pl-PL'),
        import('@univerjs/preset-sheets-note/locales/pl-PL'),
        import('@univerjs/preset-sheets-sort/locales/pl-PL'),
        import('@univerjs/preset-sheets-table/locales/pl-PL'),
      ]),
  },
  vi: {
    type: LocaleType.VI_VN,
    load: () =>
      Promise.all([
        import('@univerjs/preset-sheets-core/locales/vi-VN'),
        import('@univerjs/preset-sheets-conditional-formatting/locales/vi-VN'),
        import('@univerjs/preset-sheets-data-validation/locales/vi-VN'),
        import('@univerjs/preset-sheets-drawing/locales/vi-VN'),
        import('@univerjs/preset-sheets-filter/locales/vi-VN'),
        import('@univerjs/preset-sheets-find-replace/locales/vi-VN'),
        import('@univerjs/preset-sheets-note/locales/vi-VN'),
        import('@univerjs/preset-sheets-sort/locales/vi-VN'),
        import('@univerjs/preset-sheets-table/locales/vi-VN'),
      ]),
  },
  'zh-TW': {
    type: LocaleType.ZH_TW,
    load: () =>
      Promise.all([
        import('@univerjs/preset-sheets-core/locales/zh-TW'),
        import('@univerjs/preset-sheets-conditional-formatting/locales/zh-TW'),
        import('@univerjs/preset-sheets-data-validation/locales/zh-TW'),
        import('@univerjs/preset-sheets-drawing/locales/zh-TW'),
        import('@univerjs/preset-sheets-filter/locales/zh-TW'),
        import('@univerjs/preset-sheets-find-replace/locales/zh-TW'),
        import('@univerjs/preset-sheets-note/locales/zh-TW'),
        import('@univerjs/preset-sheets-sort/locales/zh-TW'),
        import('@univerjs/preset-sheets-table/locales/zh-TW'),
      ]),
  },
}

/**
 * Both "number stored as text" alerts title themselves "Error" (and sheets-ui
 * 0.25.1 references info keys no pack ships). Title with the numfmt pack's
 * localized "Number stored as text"; spread the namespaces because mergeLocales
 * merges shallowly.
 */
export function numberAsTextAlertLocale(pack: LocalePack, lang: Lang = 'en'): LocalePack {
  const ns = (name: string) => (pack[name] ?? {}) as Record<string, unknown>
  const info = (name: string) => (ns(name).info ?? {}) as Record<string, string>
  const title = info('sheets-numfmt-ui').forceStringInfo ?? 'Number stored as text'
  const patched = (name: string) => ({
    ...ns(name),
    // the explanation in the app's own language (the packs have none worth showing)
    info: {
      ...info(name),
      error: title,
      forceStringInfo: translateSheets(lang, 'appNumberStoredAsTextNote'),
    },
  })
  return { 'sheets-ui': patched('sheets-ui'), 'sheets-numfmt-ui': patched('sheets-numfmt-ui') }
}

/**
 * Excel wording for the insert-rows context entries: the upstream en pack
 * pairs "Insert N rows above" with "Insert N rows AFTER" (feedback #302 —
 * "it should be below, not after"; the insert itself lands directly under
 * the selection, only the label misleads). Non-English packs already say
 * below (the zh pack reads "insert below"), so the guard keys the patch to
 * the English text.
 */
export function insertRowsBelowLocale(pack: LocalePack): LocalePack {
  const sheetsUi = (pack['sheets-ui'] ?? {}) as Record<string, unknown>
  const rightClick = (sheetsUi.rightClick ?? {}) as Record<string, string>
  if (rightClick.insertRowsAfterSuffix !== 'rows after') return { 'sheets-ui': sheetsUi }
  return {
    'sheets-ui': {
      ...sheetsUi,
      rightClick: { ...rightClick, insertRowsAfterSuffix: 'rows below' },
    },
  }
}

/** A copy of the packs in which no string names Univer: the grid's own UI is GladOffice's. */
function brandUniverLocale<T>(value: T): T {
  if (typeof value === 'string') return value.replace(/\bUniver\b/g, 'GladOffice') as T
  if (Array.isArray(value)) return value.map(brandUniverLocale) as T
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [key, brandUniverLocale(inner)]),
    ) as T
  return value
}

/**
 * Univer strings the Sheets dictionaries word in every app language, the languages
 * Univer has no pack for included: the en packs say "Manager named" and "Advance
 * options", and the clipboard note asks to allow Univer. Sets them into `pack`
 * (a branded copy, or an empty one to load over the boot packs) and returns it.
 */
function fixedUniverStrings(pack: LocalePack, lang: Lang): LocalePack {
  const set = (path: string[], key: Parameters<typeof translateSheets>[1]) => {
    let node = pack as Record<string, unknown>
    for (const name of path.slice(0, -1)) {
      node[name] = { ...((node[name] ?? {}) as Record<string, unknown>) }
      node = node[name] as Record<string, unknown>
    }
    node[path.at(-1)!] = translateSheets(lang, key)
  }
  set(['ui', 'clipboard', 'authentication', 'content'], 'appClipboardAccess')
  set(['sheets-ui', 'definedName', 'managerTitle'], 'appNameManager')
  set(['sheets-data-validation-ui', 'panel', 'options'], 'appAdvancedOptions')
  // the bar of a calculation longer than a second: no pack of Univer 0.25 has its labels
  for (const stage of ['analyzing', 'calculating', 'array-analysis', 'array-calculation', 'done'])
    set(['sheets-formula', 'progress', stage], 'appGroupCalculation')
  return pack
}

/** The packs of one language merged and patched the way Sheets shows them (boot and every switch). */
export function sheetsUniverLocale(packs: LocalePack[], lang: Lang): ILanguagePack {
  const merged = mergeLocales(...packs) as LocalePack
  Object.assign(merged, numberAsTextAlertLocale(merged, lang))
  Object.assign(merged, insertRowsBelowLocale(merged))
  return fixedUniverStrings(brandUniverLocale(merged), lang) as ILanguagePack
}

export function univerLocaleFor(lang: string): LocaleType | null {
  return UNIVER_LOCALES[lang]?.type ?? null
}

/** the latest switch per runtime: a slower pack load never overrides a later choice */
const latestSwitch = new WeakMap<UniverRuntime, number>()

/**
 * Switch Univer's own UI to `lang`. English, and a language Univer has no pack for,
 * use the English packs loaded at boot (createUniver), patched the same way.
 */
export async function applyUniverLocale(runtime: UniverRuntime, lang: string): Promise<void> {
  const turn = (latestSwitch.get(runtime) ?? 0) + 1
  latestSwitch.set(runtime, turn)
  const localeService = runtime.univer.__getInjector().get(LocaleService)
  const entry = UNIVER_LOCALES[lang]
  // the fixed strings and the number-as-text note come from the Sheets dictionaries
  const [loaded] = await Promise.all([
    entry?.load(),
    loadSheetsStrings(lang as Lang).catch(() => undefined),
  ])
  if (latestSwitch.get(runtime) !== turn) return
  if (!entry || !loaded) {
    // LocaleService.load merges deeply: only the fixed strings change
    localeService.load({
      [LocaleType.EN_US]: fixedUniverStrings({}, lang as Lang),
    } as unknown as ILocales)
    localeService.setLocale(LocaleType.EN_US)
    return
  }
  const merged = sheetsUniverLocale(
    loaded.map((mod) => mod.default),
    lang as Lang,
  )
  localeService.load({ [entry.type]: merged } as unknown as ILocales)
  localeService.setLocale(entry.type)
}
