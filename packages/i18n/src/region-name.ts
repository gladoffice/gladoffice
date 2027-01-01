// SPDX-License-Identifier: Apache-2.0
// What a country or region is called in the interface language (docs/spec/i18n.md, Names of
// countries and regions): Intl's name, but for four it names otherwise than GladOffice does.
import type { Lang } from './index'

type Ours = 'CN' | 'TW' | 'HK' | 'MO'

const OURS: Record<Lang, Record<Ours, string>> = {
  en: { CN: 'Mainland China', TW: 'Taiwan', HK: 'Hong Kong', MO: 'Macau' },
  zh: { CN: '中国大陆', TW: '台湾', HK: '香港', MO: '澳门' },
  'zh-TW': { CN: '中國大陸', TW: '台灣', HK: '香港', MO: '澳門' },
  ja: { CN: '中国本土', TW: '台湾', HK: '香港', MO: 'マカオ' },
  ko: { CN: '중국 본토', TW: '대만', HK: '홍콩', MO: '마카오' },
  fr: { CN: 'Chine continentale', TW: 'Taïwan', HK: 'Hong Kong', MO: 'Macao' },
  de: { CN: 'Festlandchina', TW: 'Taiwan', HK: 'Hongkong', MO: 'Macau' },
  es: { CN: 'China continental', TW: 'Taiwán', HK: 'Hong Kong', MO: 'Macao' },
  pt: { CN: 'China continental', TW: 'Taiwan', HK: 'Hong Kong', MO: 'Macau' },
  it: { CN: 'Cina continentale', TW: 'Taiwan', HK: 'Hong Kong', MO: 'Macao' },
  nl: { CN: 'Vasteland van China', TW: 'Taiwan', HK: 'Hongkong', MO: 'Macau' },
  pl: { CN: 'Chiny kontynentalne', TW: 'Tajwan', HK: 'Hongkong', MO: 'Makau' },
  cs: { CN: 'Pevninská Čína', TW: 'Tchaj-wan', HK: 'Hongkong', MO: 'Macao' },
  ru: { CN: 'Материковый Китай', TW: 'Тайвань', HK: 'Гонконг', MO: 'Макао' },
  ar: { CN: 'بر الصين الرئيسي', TW: 'تايوان', HK: 'هونغ كونغ', MO: 'ماكاو' },
  he: { CN: 'סין היבשתית', TW: 'טייוואן', HK: 'הונג קונג', MO: 'מקאו' },
  hi: { CN: 'चीन की मुख्य भूमि', TW: 'ताइवान', HK: 'हांगकांग', MO: 'मकाऊ' },
  th: { CN: 'จีนแผ่นดินใหญ่', TW: 'ไต้หวัน', HK: 'ฮ่องกง', MO: 'มาเก๊า' },
  vi: { CN: 'Trung Quốc đại lục', TW: 'Đài Loan', HK: 'Hồng Kông', MO: 'Ma Cao' },
  id: { CN: 'Tiongkok Daratan', TW: 'Taiwan', HK: 'Hong Kong', MO: 'Makau' },
  ms: { CN: 'Tanah Besar China', TW: 'Taiwan', HK: 'Hong Kong', MO: 'Macau' },
}

const intl = new Map<Lang, Intl.DisplayNames>()
function intlName(code: string, lang: Lang): string {
  let names = intl.get(lang)
  if (!names) intl.set(lang, (names = new Intl.DisplayNames([lang], { type: 'region' })))
  return names.of(code) ?? code
}

/** The name of a country or region (an ISO 3166 code of two capitals). */
export const regionName = (code: string, lang: Lang): string =>
  OURS[lang][code as Ours] ?? intlName(code, lang)

/** short names people type that are no code */
const SHORT: Readonly<Record<string, string>> = { US: 'USA', GB: 'UK', AE: 'UAE' }

/** What else a search finds it by: its code, a short name, its English name, and "China" for the
 *  four above. */
export const regionAliases = (code: string, lang: Lang): string[] => [
  code,
  ...(SHORT[code] ? [SHORT[code]] : []),
  regionName(code, 'en'),
  ...(code in OURS.en ? [intlName('CN', 'en'), intlName('CN', lang)] : []),
]

/** The choices of a list of countries and regions, in the order of their names. */
export const regionOptions = (
  codes: readonly string[],
  lang: Lang,
): { value: string; label: string }[] =>
  codes
    .map((value) => ({ value, label: regionName(value, lang) }))
    .sort((a, b) => a.label.localeCompare(b.label, lang))
