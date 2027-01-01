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

const BOE_2027 = 'https://www.boe.es/diario_boe/txt.php?id=BOE-A-2026-21254'
const CEUTA_2027 =
  'https://www.laboral-social.com/sites/laboral-social.com/files/fiestas-laborales-ceuta-2027.pdf'
const ASSUMPTION = ['Assumption Day', '圣母升天节', 'Asunción de la Virgen']
const JOSEPH = ["Saint Joseph's Day", '圣约瑟节', 'San José']

/**
 * Where python-holidays differs from a government's own list: `[place, first year, last year,
 * { remove: [[day or null for any, English name]], add: [[day, names]] }, the official page]`.
 * An entry whose day to remove is gone, or whose day to add is there, stops the script: the source
 * has been put right, so delete the entry.
 * @type {[string, number, number, { remove?: [number | null, string][], add?: [number, string[]][] }, string][]}
 */
const DAYS = [
  // the celebration, since 1977 on a Sunday, is no public holiday, nor is 4 November since 2024:
  // https://www.normattiva.it/eli/id/2024/03/16/24G00044/ORIGINAL
  [
    'IT',
    1977,
    Infinity,
    { remove: [[null, 'National Unity Day']] },
    'https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:legge:1977-03-05;54',
  ],
  // a restricted holiday in 2027
  [
    'IN',
    2027,
    2027,
    { remove: [[306, 'Maha Shivaratri']] },
    'https://www.gconnect.in/gc22/wp-content/uploads/2026/07/Holiday-list-2027.pdf',
  ],
  [
    'AU-VIC',
    2027,
    2027,
    {
      remove: [[924, 'Friday before the AFL Grand Final']],
      add: [[1001, ['Friday before the AFL Grand Final', '澳式足球联赛总决赛前星期五']]],
    },
    'https://www.mcv.vic.gov.au/sites/default/files/2026-09/MCV_2027_Calendar.pdf',
  ],
  [
    'AU-ACT',
    2027,
    2027,
    { add: [[425, ['ANZAC Day', '澳新军团日']]] },
    'https://www.cmtedd.act.gov.au/open_government/inform/act_government_media_releases/michael-pettersson-mla-media-releases/2026/anzac-day-2027-public-holiday-arrangements',
  ],
  ['ES-CN', 2027, 2027, { remove: [[531, 'Day of the Canary Islands']] }, BOE_2027],
  ['ES-EX', 2027, 2027, { add: [[1011, ASSUMPTION]] }, BOE_2027],
  ['ES-GA', 2027, 2027, { add: [[319, JOSEPH]] }, BOE_2027],
  ['ES-MD', 2027, 2027, { remove: [[503, 'Madrid Day']], add: [[816, ASSUMPTION]] }, BOE_2027],
  ['ES-NC', 2027, 2027, { add: [[319, JOSEPH]] }, BOE_2027],
  [
    'ES-PV',
    2027,
    2027,
    {
      remove: [[319, "Saint Joseph's Day"]],
      add: [
        [
          1007,
          [
            'Anniversary of the First Basque Government',
            '首届巴斯克政府成立纪念日',
            'Aniversario 1er Gobierno Euskadi',
          ],
        ],
      ],
    },
    BOE_2027,
  ],
  ['ES-VC', 2027, 2027, { remove: [[624, 'Saint John the Baptist']] }, BOE_2027],
  [
    'ES-CE',
    2027,
    2027,
    {
      remove: [
        [309, 'Eid al-Fitr'],
        [516, 'Eid al-Adha'],
        [614, "Saint Anthony's Day"],
      ],
      add: [
        [310, ['Eid al-Fitr', '开斋节', 'Fiesta de Culminación del Ramadán-Eidul Fitr']],
        [517, ['Eid al-Adha', '宰牲节', 'Fiesta del Sacrificio-Eidul Adha']],
      ],
    },
    CEUTA_2027,
  ],
  [
    'ES-ML',
    2027,
    2027,
    {
      remove: [
        [309, 'Eid al-Fitr'],
        [516, 'Eid al-Adha'],
      ],
      add: [
        [310, ['Eid al-Fitr', '开斋节', 'Fiesta del Eid Fitr']],
        [517, ['Eid al-Adha', '宰牲节', 'Fiesta del Sacrificio-Aid Al Adha']],
      ],
    },
    BOE_2027,
  ],
]

/** the days offices are closed, where python-holidays says otherwise, each with its source */
const WEEKENDS = {
  // the government's five-day week
  HK: [
    [
      ['1950-01-01', [0]],
      ['2006-07-01', [0, 6]],
    ],
    'https://www.info.gov.hk/gia/general/200605/08/P200605080144.htm',
  ],
  AI: [
    [['2001-01-01', [0, 6]]],
    'https://www.gov.uk/world/organisations/the-governors-office-anguilla',
  ],
  KN: [[['1983-01-01', [0, 6]]], 'https://www.gov.kn/?p=5973'],
  // Decreto 11.783 of 2001
  PY: [
    [
      ['1991-01-01', [0]],
      ['2001-01-01', [0, 6]],
    ],
    'https://studylib.es/doc/4934004/',
  ],
  // article 173 of the labour law of 7 May 2012, in force a year later
  VE: [
    [
      ['1950-01-01', [0]],
      ['2013-05-07', [0, 6]],
    ],
    'https://faolex.fao.org/docs/pdf/ven219669.pdf',
  ],
  // Decree 24/09
  CD: [
    [
      ['1980-01-01', [0]],
      ['2024-02-17', [0, 6]],
    ],
    'https://www.mediacongo.net/article-actualite-136653_la_rdc_bascule_en_semaine_anglaise.html',
  ],
  MR: [
    [
      ['1950-01-01', [5, 6]],
      ['2014-10-01', [0, 6]],
    ],
    'https://www.financialafrik.com/2014/09/12/mauritanieeconomietravail-retour-au-week-end-universel',
  ],
  NP: [
    [
      ['2010-01-01', [6]],
      ['2022-05-15', [0, 6]],
      ['2022-06-15', [6]],
      ['2026-04-06', [0, 6]],
    ],
    'https://kathmandupost.com/national/2026/04/05/government-announces-two-day-weekend-amid-fuel-crisis',
  ],
  LY: [
    [
      ['1988-01-01', [5]],
      ['2012-08-26', [5, 6]],
    ],
    'https://anba.com.br/en/libyans-two-resting-days-a-week/',
  ],
  // the banks' days
  PS: [
    [['1989-01-01', [5, 6]]],
    'https://regalert.today/document/a42634c7-3774-4ffb-a402-b73ced5cefc9',
  ],
  SO: [[['1961-01-01', [5]]], 'https://www.trtafrika.com/english/article/e22b16537522'],
}

/** Puts `DAYS` right in the raw file of a place; `national` is its country's when it is a part. */
function corrected(place, raw, national) {
  const list = national ? raw.add : raw.days
  for (const [where, from, to, { remove = [], add = [] }, source] of DAYS) {
    if (where !== place) continue
    const stop = (what) => {
      throw new Error(`${place}: ${what}; is the source right now? ${source}`)
    }
    for (const [day, name] of remove) {
      let found = 0
      for (const year of Object.keys(list).filter((year) => +year >= from && +year <= to)) {
        const kept = []
        for (let i = 0; i < list[year].length; i += 3) {
          const record = list[year].slice(i, i + 3)
          const hit = raw.names[record[1]][0] === name && (day === null || record[0] === day)
          if (hit) found++
          else kept.push(...record)
        }
        list[year] = kept
      }
      if (!found) stop(`no ${name} on ${day} to remove`)
    }
    for (const [day, names] of add)
      for (let year = from; year <= to; year++) {
        const flat = (list[year] ??= [])
        for (let i = 0; i < flat.length; i += 3)
          if (flat[i] === day && raw.names[flat[i + 1]][0] === names[0])
            stop(`${names[0]} is on ${day} already`)
        flat.push(day, raw.names.push(names) - 1, 0)
      }
  }
  return raw
}

function weekendOf(code, weekend) {
  const [ours, source] = WEEKENDS[code] ?? [weekend]
  if (source && same(ours, weekend)) throw new Error(`${code}: the weekend is right now; ${source}`)
  return ours
}

function partOf(code, national, nationalName, [id, en, zh]) {
  const part = corrected(`${code}-${id}`, read(source, 'sub', code, `${id}.json`), national)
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
  const national = corrected(code, read(source, `${code}.json`))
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
    weekend: weekendOf(code, national.weekend),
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
