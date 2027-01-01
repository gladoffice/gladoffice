// SPDX-License-Identifier: Apache-2.0
// The cities whose time can be shown (docs/spec/tools.md, Time zones), named in the interface
// languages: our table of capitals and large cities (@gladoffice/geo), then the city CLDR names each
// other zone after (tools/zone-places.mjs).
import { CITIES, cityLabel } from '@gladoffice/geo/cities'
import { loadCityNames } from '@gladoffice/geo/city-names'
import type { Lang } from '@gladoffice/i18n'
import { regionAliases, regionName } from '@gladoffice/i18n/region-name'
import { normalize, rank, type RankFields } from '@gladoffice/i18n/search-rank'
import { CITY_ZONES } from './city-zones'
import { isZone } from './is-zone'

/** A city and its time zone. */
export interface Place {
  /** what an address and the settings keep: the zone it gives its name, else its English name */
  id: string
  zone: string
  city: string
  /** its country or region; '' for UTC, and for a zone that is not in the list */
  region: string
}

interface Entry extends Place {
  fields: RankFields
  /** how far before the others of its country or region, when that is what was typed */
  leads: number
}

export interface Places {
  lang: Lang
  all: readonly Entry[]
  /** the place of an id, or of any name of a zone; a zone that is not in the list is named after
   *  its identifier, and anything else is no place */
  of: (id: string) => Place | undefined
}

/** the city a country's list begins with, where the shortest name would not be the expected one */
const FIRST: Readonly<Record<string, string>> = {
  AR: 'Buenos Aires',
  AU: 'Sydney',
  BR: 'São Paulo',
  CA: 'Toronto',
  CN: 'Beijing',
  IN: 'New Delhi',
  MN: 'Ulaanbaatar',
  MX: 'Mexico City',
  RU: 'Moscow',
  US: 'New York',
}
/** cities that are a region of their own and have its name, which is ours and not CLDR's */
const CITY_REGIONS: readonly string[] = ['HK', 'MO']
/** a city in a zone that is named after another country's */
const REGIONS: Readonly<Record<string, string>> = { Pristina: 'XK' }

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
  const [{ default: rows }, { default: inEnglish }, { default: names }, localNames] =
    await Promise.all([
      import('./places.json') as Promise<{ default: (string | number)[][] }>,
      english(),
      cities[lang](),
      loadCityNames(lang),
    ])
  const zones = rows.map(([ids, code, main], at) => ({
    names: String(ids).split(' '),
    code: String(code),
    // a place with one zone is known by it, whatever CLDR says of it (Macau)
    main: !!main || rows.filter((row) => row[1] === code).length === 1,
    city: names[at]!,
    english: inEnglish[at]!,
  }))
  const entry = (
    place: Omit<Place, 'region'>,
    code: string,
    inEnglish: string,
    others: readonly string[],
    leads: number,
  ): Entry => {
    const region = code && regionName(code, lang)
    const aliases = code ? regionAliases(code, lang) : ['GMT']
    const en = normalize(inEnglish)
    if (CITY_REGIONS.includes(code)) place = { ...place, city: region }
    return {
      ...place,
      region,
      leads,
      fields: {
        name: normalize(place.city),
        en,
        // a country typed in full, but for its code, finds its cities before a city with that word
        // in its name: India before Indianapolis, UK before Nuuk
        others: [en, ...[...others, region, ...aliases.slice(1)].map(normalize)],
        context: normalize([region, ...aliases].join(' ')),
      },
    }
  }

  const byId = new Map<string, Entry>()
  const all: Entry[] = []
  for (const zone of zones) {
    const id = zone.names[0]!
    const others = [zone.city, zone.english, ...zone.names.map(lastPart)]
    // not by its older names: Chongqing once had a zone, which is Shanghai's now
    const known = [zone.english, lastPart(id)].map(normalize)
    const here = CITIES.filter(({ name }) => CITY_ZONES[name] === id)
    // the city the zone is named after, which may have another spelling here; a zone named like
    // its country (Panama, Maldives) has no city of its own, and ours stands for it
    const own =
      here.find(({ name, aliases = [] }) =>
        [name, ...aliases].some((each) => known.includes(normalize(each))),
      ) ?? (zone.code && zone.english === regionName(zone.code, 'en') ? here[0] : undefined)
    let named: Entry | undefined
    for (const city of here) {
      const { name, aliases = [] } = city
      const code = REGIONS[name] ?? zone.code
      const place = entry(
        { id: city === own ? id : name, zone: id, city: cityLabel(name, localNames) },
        code,
        name,
        city === own ? [...aliases, ...others] : aliases,
        FIRST[code] === name ? 2 : Number(city === own && zone.main),
      )
      if (city === own) named = place
      all.push(place)
      byId.set(name, place)
    }
    if (!named) {
      named = entry(
        { id, zone: id, city: zone.city },
        zone.code,
        zone.english,
        others,
        Number(zone.main),
      )
      all.push(named)
    }
    for (const name of zone.names) byId.set(name, named)
  }
  return {
    lang,
    all,
    of: (id) =>
      byId.get(id) ?? (isZone(id) ? { id, zone: id, city: lastPart(id), region: '' } : undefined),
  }
}

/** The places a typed city, country or region names, in the interface language or English, best first. */
export const findPlaces = (places: Places, typed: string): Place[] =>
  rank(places.all, typed, ({ fields }) => fields, {
    lang: places.lang,
    first: ({ leads, fields }) => (fields.context?.includes(normalize(typed)) ? leads : 0),
  })
