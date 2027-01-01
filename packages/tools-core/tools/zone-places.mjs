// SPDX-License-Identifier: Apache-2.0
// Writes packages/tools-core/src/zones/places.json (the time zones with their countries) and
// src/zones/cities/<language>.json (their cities, in the same order) from Unicode CLDR's JSON
// packages (Unicode License V3; NOTICE.md, Time zones and their cities). Run it by hand when CLDR
// has a new version: unpack cldr-bcp47, cldr-core and cldr-dates-full from npm side by side, then
//   node packages/tools-core/tools/zone-places.mjs <cldr-bcp47> <cldr-core> <cldr-dates-full>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [bcp47, core, dates] = process.argv.slice(2)
if (!dates)
  throw new Error('usage: node zone-places.mjs <cldr-bcp47> <cldr-core> <cldr-dates-full>')
const read = (...path) => JSON.parse(readFileSync(join(...path), 'utf8'))

// the interface's languages by CLDR's names
const LANGS = 'ar cs de en es fr he hi id it ja ko ms nl pl pt ru th vi zh'.split(' ')
const FOLDERS = { ...Object.fromEntries(LANGS.map((lang) => [lang, lang])), 'zh-TW': 'zh-Hant' }

/** the zone that stands for its time in the country, such as New York for Eastern Time */
const mainZones = new Set(
  read(core, 'supplemental/metaZones.json')
    .supplemental.metaZones.metazones.map(({ mapZone }) => mapZone)
    .filter(({ _territory }) => _territory === '001')
    .map(({ _type }) => _type),
)

/** the one zone of a country that has several but is known by one, such as Shanghai */
const primary = read(core, 'supplemental/primaryZones.json').supplemental.primaryZones

const places = []
for (const [id, zone] of Object.entries(read(bcp47, 'bcp47/timezone.json').keyword.u.tz)) {
  if (id.startsWith('_') || zone._deprecated || !zone._alias) continue
  const [name] = zone._alias.split(' ')
  // no place: offsets, "unknown" and the POSIX names
  if (
    id !== 'utc' &&
    !/^(Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific)\//.test(
      name,
    )
  )
    continue
  const country = id === 'utc' ? '' : (zone._region ?? id.slice(0, 2)).toUpperCase()
  const main = primary[country] ? primary[country] === name : mainZones.has(name)
  places.push([zone._alias, country, ...(main ? [1] : [])])
}
places.sort(([a], [b]) => (a < b ? -1 : 1))
if (places.length < 400)
  throw new Error(`only ${places.length} zones: is this CLDR's timezone.json?`)

const citiesOf = (folder) => {
  const zones = read(dates, 'main', folder, 'timeZoneNames.json').main[folder].dates.timeZoneNames
    .zone
  return (name) => name.split('/').reduce((at, part) => at?.[part], zones)?.exemplarCity
}
const english = citiesOf('en')
const folder = new URL('../src/zones/', import.meta.url)
const write = (name, rows) =>
  writeFileSync(new URL(name, folder), `[\n${rows.map((row) => `  ${row}`).join(',\n')}\n]\n`)
const list = (row) => `[${row.map((value) => JSON.stringify(value)).join(', ')}]`
mkdirSync(new URL('cities/', folder), { recursive: true })
write('places.json', places.map(list))
for (const [lang, name] of Object.entries(FOLDERS)) {
  const city = citiesOf(name)
  write(
    `cities/${lang}.json`,
    places.map(([ids]) => {
      const id = ids.split(' ')[0]
      // CLDR leaves out a city whose name is the one in the zone's identifier; Macau has one
      // spelling in our English (docs/spec/i18n.md, Names of countries and regions)
      return JSON.stringify(
        id === 'Etc/UTC'
          ? 'UTC'
          : lang === 'en' && id === 'Asia/Macau'
            ? 'Macau'
            : (city(id) ?? english(id) ?? id.split('/').at(-1).replaceAll('_', ' ')),
      )
    }),
  )
}
console.log(`${places.length} zones, ${Object.keys(FOLDERS).length} languages`)
