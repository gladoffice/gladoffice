// SPDX-License-Identifier: Apache-2.0
// The places with a time zone of their own (docs/spec/tools.md, Time zones), named in the
// interface languages: CLDR's zones and cities (tools/zone-places.mjs).
import type { Lang } from '@gladoffice/i18n'
import { regionAliases, regionName } from '@gladoffice/i18n/region-name'
import { normalize, rank, type RankFields } from '@gladoffice/i18n/search-rank'

/** A city that stands for a time zone. */
export interface Place {
  zone: string
  city: string
  /** its country or region; '' for UTC, and for a zone that is not in the list */
  region: string
}

interface Entry extends Place {
  /** the zone's other names: a browser may answer with any of them */
  names: string[]
  fields: RankFields
  /** the city the country's time is known by, such as New York */
  main: boolean
}

export interface Places {
  lang: Lang
  all: readonly Entry[]
  /** the place of a zone by any of its names; one not in the list is named after its identifier */
  of: (zone: string) => Place
}

type Names = Promise<{ default: string[] }>
const english = (): Names => import('./cities/en.json')
const cities: Record<Lang, () => Names> = {
  en: english,
  ar: () => import('./cities/ar.json'),
  cs: () => import('./cities/cs.json'),
  de: () => import('./cities/de.json'),
  es: () => import('./cities/es.json'),
  fr: () => import('./cities/fr.json'),
  he: () => import('./cities/he.json'),
  hi: () => import('./cities/hi.json'),
  id: () => import('./cities/id.json'),
  it: () => import('./cities/it.json'),
  ja: () => import('./cities/ja.json'),
  ko: () => import('./cities/ko.json'),
  ms: () => import('./cities/ms.json'),
  nl: () => import('./cities/nl.json'),
  pl: () => import('./cities/pl.json'),
  pt: () => import('./cities/pt.json'),
  ru: () => import('./cities/ru.json'),
  th: () => import('./cities/th.json'),
  vi: () => import('./cities/vi.json'),
  zh: () => import('./cities/zh.json'),
  'zh-TW': () => import('./cities/zh-TW.json'),
}

const lastPart = (zone: string) => zone.split('/').at(-1)!.replaceAll('_', ' ')

/** All places, named in an interface language. */
export async function loadPlaces(lang: Lang): Promise<Places> {
  const [{ default: rows }, { default: inEnglish }, { default: names }] = await Promise.all([
    import('./places.json') as Promise<{ default: (string | number)[][] }>,
    english(),
    cities[lang](),
  ])
  const all = rows.map(([ids, region, main], at): Entry => {
    const own = String(ids).split(' ')
    const code = String(region)
    const place = {
      zone: own[0]!,
      city: names[at]!,
      region: code && regionName(code, lang),
    }
    const en = normalize(inEnglish[at]!)
    return {
      ...place,
      names: own,
      main: !!main,
      fields: {
        name: normalize(place.city),
        en,
        others: [en, ...own.map((id) => normalize(lastPart(id)))],
        context: normalize(
          [place.region, ...(code ? regionAliases(code, lang) : ['GMT'])].join(' '),
        ),
      },
    }
  })
  const byName = new Map(all.flatMap((entry) => entry.names.map((name) => [name, entry])))
  return {
    lang,
    all,
    of: (zone) => byName.get(zone) ?? { zone, city: lastPart(zone), region: '' },
  }
}

/** The places a typed city, country or region names, in the interface language or English, best first. */
export const findPlaces = (places: Places, typed: string): Place[] =>
  rank(places.all, typed, ({ fields }) => fields, {
    lang: places.lang,
    // "China" means Shanghai before Hong Kong, which it finds too
    first: ({ main, region }) => main && normalize(region).includes(normalize(typed)),
  })
