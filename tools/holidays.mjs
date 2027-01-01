// SPDX-License-Identifier: Apache-2.0
// Writes packages/tools-core/src/holidays/data/<code>.json, one small file a country or region,
// from the output of AHCal's holiday generator (python-holidays; docs/spec/holidays.md, which
// also says how the data is renewed each year). Run it by hand:
//   node tools/holidays.mjs <AHCal's folder>/apps/web
import { mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { s2twp } from './zh-tw.mjs'

const web = process.argv[2]
if (!web) throw new Error("usage: node tools/holidays.mjs <AHCal's folder>/apps/web")
const read = (...path) => JSON.parse(readFileSync(join(web, ...path), 'utf8'))
const { version } = read('src/data/world-holidays-version.json')
const index = read('src/data/world-holidays-index.json')
const parts = read('src/data/world-holidays-subdivisions.json').countries
const source = join('public/data/holidays', version)
const out = fileURLToPath(new URL('../packages/tools-core/src/holidays/data/', import.meta.url))

// the generator's flags
const OBSERVANCE = 1
const OBSERVED = 2
const ESTIMATED = 4
const BRIDGE = 8
const APPROXIMATE = 16
/** ours (packages/tools-core/src/holidays/index.ts) */
const flagsOf = (flags) =>
  (flags & OBSERVED ? 1 : 0) |
  (flags & BRIDGE ? 2 : 0) |
  (flags & (ESTIMATED | APPROXIMATE) ? 4 : 0)

/** the places whose own names are written in Traditional Chinese */
const TRADITIONAL = ['HK', 'MO', 'TW']

/** [English, Chinese, Traditional Chinese, the country's language]; without the trailing empty ones */
function nameOf([en, zh, local = ''], code) {
  const english = en.replace(/\bMacao\b/g, 'Macau')
  const chinese = zh || english
  const traditional = TRADITIONAL.includes(code) && local ? local : s2twp(chinese)
  const name = [english, chinese, traditional === chinese ? '' : traditional, local]
  while (!name.at(-1)) name.pop()
  return name
}

/** a name table that holds only the names its records use */
function table(names, code) {
  const used = new Map()
  const list = []
  return {
    list,
    at(index) {
      if (!used.has(index)) used.set(index, list.push(nameOf(names[index], code)) - 1)
      return used.get(index)
    },
  }
}

/**
 * `year -> [month*100+day, name, flags, …]` as rows `[name, flags, first year, years, days]`: a
 * holiday is one row for as long as it comes every year, with one day where that never changes.
 */
function rows(byYear, size, keep) {
  const series = new Map()
  for (const [year, flat] of Object.entries(byYear))
    for (let i = 0; i < flat.length; i += size) {
      const record = keep(flat[i + 1], size === 3 ? flat[i + 2] : 0)
      if (!record) continue
      const key = record.join()
      if (!series.has(key)) series.set(key, { record, runs: [] })
      const { runs } = series.get(key)
      const open = runs.filter((run) => run.first + run.days.length === +year)
      // two in one year (an Islamic feast): the one that had the same day goes on
      const run = open.find(({ days }) => days.at(-1) === flat[i]) ?? open[0]
      if (run) run.days.push(flat[i])
      else runs.push({ first: +year, days: [flat[i]] })
    }
  return [...series.values()].flatMap(({ record, runs }) =>
    runs.map(({ first, days }) => [
      ...record,
      first,
      days.length,
      ...(days.every((day) => day === days[0]) ? [days[0]] : days),
    ]),
  )
}

const filled = (value) => (value && Object.keys(value).length ? value : undefined)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

function partOf(code, national, nationalName, [id, en, zh]) {
  const part = read(source, 'sub', code, `${id}.json`)
  const names = table(part.names, code)
  const local = Object.entries(part.local ?? {}).flatMap(([index, name]) => {
    const at = nationalName.known(+index)
    return at === undefined ? [] : [[at, name]]
  })
  return {
    id,
    name: nameOf([en, zh], ''),
    names: names.list,
    add: rows(part.add, 3, (name, flags) =>
      flags & OBSERVANCE ? null : [names.at(name), flagsOf(flags)],
    ),
    // a national record that is no day off is not in the country's rows
    del: rows(part.del, 2, (name) => {
      const at = nationalName.known(name)
      return at === undefined ? null : [at]
    }),
    local: local.length ? Object.fromEntries(local) : undefined,
    work: part.work,
    weekend: part.weekend,
    complete: part.complete,
  }
}

function fileOf(info) {
  const { code } = info
  const national = read(source, `${code}.json`)
  const names = table(national.names, code)
  const used = new Map()
  const days = rows(national.days, 3, (name, flags) => {
    if (flags & OBSERVANCE) return null
    used.set(name, names.at(name))
    return [used.get(name), flagsOf(flags)]
  })
  const notices = Object.keys(national.notices ?? {}).map(Number)
  return {
    code,
    lang: info.lang?.replace('_', '-'),
    asOf: index.asOf,
    years: info.publicYears,
    complete: same(national.complete, info.publicYears) ? undefined : national.complete,
    announced: notices.length ? Math.max(...notices) : undefined,
    weekend: national.weekend,
    names: names.list,
    days,
    work: filled(national.work),
    // the country's own list is that of this part (Great Britain: England and Wales)
    base:
      info.subdivision === 'ENG'
        ? ['England and Wales', '英格兰和威尔士', '英格蘭和威爾斯']
        : undefined,
    regional: info.regional && !parts[code] ? true : undefined,
    parts: parts[code]?.map((part) =>
      partOf(code, national, { known: (name) => used.get(name) }, part),
    ),
  }
}

mkdirSync(out, { recursive: true })
let bytes = 0
const written = new Set()
// some rocks without people have no public holiday at all
for (const info of index.countries.filter(({ publicYears }) => publicYears)) {
  if (!existsSync(join(web, source, `${info.code}.json`))) throw new Error(`no ${info.code}.json`)
  const text = `${JSON.stringify(fileOf(info))}\n`
  writeFileSync(join(out, `${info.code}.json`), text)
  written.add(`${info.code}.json`)
  bytes += text.length
}
const left = readdirSync(out).filter((file) => !written.has(file))
if (left.length) console.log(`No longer in the data, delete by hand: ${left.join(' ')}`)
console.log(`${written.size} countries and regions, ${Math.round(bytes / 1000)} KB, ${index.asOf}`)
