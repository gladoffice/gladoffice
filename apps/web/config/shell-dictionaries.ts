// SPDX-License-Identifier: Apache-2.0
import type { Lang } from '../../../packages/i18n/src/index'
import { en, type ShellStrings } from '../src/i18n/en'
import { enLate } from '../src/i18n/en-late'
import shellZh from '../src/i18n/zh'
import shellZhTW from '../src/i18n/zh-TW'
import shellFr from '../src/i18n/fr'
import shellDe from '../src/i18n/de'
import shellEs from '../src/i18n/es'
import shellJa from '../src/i18n/ja'
import shellKo from '../src/i18n/ko'
import shellPt from '../src/i18n/pt'
import shellIt from '../src/i18n/it'
import shellRu from '../src/i18n/ru'
import shellAr from '../src/i18n/ar'
import shellHi from '../src/i18n/hi'
import shellId from '../src/i18n/id'
import shellVi from '../src/i18n/vi'
import shellTh from '../src/i18n/th'
import shellNl from '../src/i18n/nl'
import shellPl from '../src/i18n/pl'
import shellCs from '../src/i18n/cs'
import shellMs from '../src/i18n/ms'
import shellHe from '../src/i18n/he'

const shellEn: ShellStrings = { ...en, ...enLate }

const SHELL_DICTIONARIES: Partial<Record<Lang, ShellStrings>> = {
  en: shellEn,
  fr: shellFr,
  zh: shellZh,
  'zh-TW': shellZhTW,
  de: shellDe,
  es: shellEs,
  ja: shellJa,
  ko: shellKo,
  pt: shellPt,
  it: shellIt,
  ru: shellRu,
  ar: shellAr,
  hi: shellHi,
  id: shellId,
  vi: shellVi,
  th: shellTh,
  nl: shellNl,
  pl: shellPl,
  cs: shellCs,
  ms: shellMs,
  he: shellHe,
}
export const shellStrings = (lang: Lang) => ({ ...shellEn, ...SHELL_DICTIONARIES[lang] })
