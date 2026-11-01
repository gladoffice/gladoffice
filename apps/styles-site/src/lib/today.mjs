// SPDX-License-Identifier: Apache-2.0
/**
 * Today's style (docs/spec/styles-site.md, Today's style): which occasion a day shows, the
 * per-language script Home and the calendar load in their head, and the calendar's dates.
 *
 * `todayOf`, `occasionIn`, `themeCss` and `start` run in the browser: the build writes their
 * source into the script (`todayScript`), so they are plain ES5, use nothing from outside but
 * each other, and the tests call the very functions that ship.
 */

/** stylepick's shape languages (packages/stylepick/data/shapes.json, SHAPE_CSS), in data order */
export const SHAPES = /** @type {const} */ ([
  'sharp',
  'soft',
  'pill',
  'ink',
  'brutal',
  'paper',
  'sketchy',
  'pixel',
  'glass',
])

/** the movable occasions, major first: the winner when two fall on one day */
const MOVABLE_ORDER = [
  'easter',
  'eid-al-fitr',
  'eid-al-adha',
  'chinese-new-year',
  'diwali',
  'ramadan',
  'passover',
  'hanukkah',
  'rosh-hashanah',
  'thanksgiving',
  'mid-autumn-festival',
  'holi',
  'vesak',
  'dragon-boat-festival',
  'lantern-festival',
  'mothers-day',
  'fathers-day',
  'black-friday',
  'rio-carnival',
  'oktoberfest',
  'chuseok',
  'qingming-festival',
  'loy-krathong',
  'sharad-navratri',
  'makar-sankranti',
  'enkutatash',
  'double-ninth-festival',
  'qixi-festival',
  'winter-solstice',
  'summer-solstice',
  'earth-hour',
  'world-sleep-day',
  'rare-disease-day',
  'programmers-day',
]

/**
 * Occasions kept on two dates a year by two traditions: the site uses only the first, the
 * most international (the data lists Western Easter, US Thanksgiving and Vesak by its rule
 * first).
 */
export const FIRST_DATE_ONLY = ['easter', 'thanksgiving', 'vesak']

/**
 * The movable dates, `{ id: { year: ["MM-DD", …] } }`: a per-year dataset's (the 1901-2100
 * tables), else occasions.json's `dates`; the occasions of FIRST_DATE_ONLY keep their first
 * date only, on Home and in the calendar.
 */
/** @typedef {Record<string, Record<string, string[]>>} Dates */
/**
 * @param {{ id: string, date?: string, dates?: Record<string, string[]> }[]} occasions
 * @param {Dates} [dataset]
 * @returns {Dates}
 */
export function movableDates(occasions, dataset) {
  /** @type {Dates} */
  const out = {}
  for (const o of occasions) {
    const dates = dataset?.[o.id] ?? o.dates
    if (o.date || !dates) continue
    out[o.id] = FIRST_DATE_ONLY.includes(o.id)
      ? Object.fromEntries(Object.entries(dates).map(([y, list]) => [y, list.slice(0, 1)]))
      : dates
  }
  return out
}

const mmdd = (date) => date.replace('-', '')

/**
 * The movable occasion each day of each year shows on Home, `{ year: { MMDD: index } }`, for
 * `years` ([first, last]): the earlier in MOVABLE_ORDER wins, then the earlier in `ids`.
 * `ids` lists the occasions that have a theme, by their index in the script.
 */
/**
 * @param {Dates} dates
 * @param {string[]} ids
 * @param {[number, number]} years
 * @returns {Record<string, Record<string, number>>}
 */
export function movableDays(dates, ids, years) {
  const rank = (id) => {
    const i = MOVABLE_ORDER.indexOf(id)
    return i < 0 ? MOVABLE_ORDER.length + ids.indexOf(id) : i
  }
  /** @type {Record<string, Record<string, number>>} */
  const out = {}
  for (const id of ids) {
    const perYear = dates[id]
    if (!perYear) continue
    for (const [year, list] of Object.entries(perYear)) {
      const y = Number(year)
      if (y < years[0] || y > years[1]) continue
      const days = FIRST_DATE_ONLY.includes(id) ? list.slice(0, 1) : list
      for (const day of days) {
        const key = mmdd(day)
        const row = (out[year] ??= {})
        const now = row[key]
        if (now === undefined || rank(id) < rank(ids[now])) row[key] = ids.indexOf(id)
      }
    }
  }
  return out
}

/**
 * The calendar's movable dates (The calendar): per occasion one entry per year from `y0`,
 * `"MMDD"`, `"MMDD,MMDD"` or `""`, every date of the occasion.
 */
/**
 * @param {Dates} dates
 * @returns {{ y0: number, y1: number, d: Record<string, string[]> }}
 */
export function calendarData(dates) {
  let y0 = Infinity
  let y1 = -Infinity
  for (const perYear of Object.values(dates))
    for (const year of Object.keys(perYear)) {
      y0 = Math.min(y0, Number(year))
      y1 = Math.max(y1, Number(year))
    }
  /** @type {Record<string, string[]>} */
  const d = {}
  if (y0 > y1) return { y0: 0, y1: -1, d }
  for (const [id, perYear] of Object.entries(dates)) {
    const list = []
    for (let y = y0; y <= y1; y++) list.push((perYear[y] ?? []).map(mmdd).join(','))
    while (list.length && list[list.length - 1] === '') list.pop()
    d[id] = list
  }
  return { y0, y1, d }
}

// --- in the browser -----------------------------------------------------------------------
// D: { l: lang, b: site base, u: thumbnail base, p: preview link with ID, s: use link with ID,
//      F: [[font stack, font file slug]], t: [theme], o: [[id, name, template, theme, MMDD
//      of a fixed date or "", thumbnail 1|0]], m: { year: { MMDD: occasion } } }
// theme: [light colours (8 × 6 hex), dark colours, display font, weight, body font, weight,
//         card radius, button radius, line, shape language]

/** the occasion a local date shows: a movable one, else the fixed one, else -1 */
export function todayOf(D, now) {
  var p = function (n) {
    return (n < 10 ? '0' : '') + n
  }
  var key = p(now.getMonth() + 1) + p(now.getDate())
  var row = D.m[now.getFullYear()]
  if (row && row[key] !== undefined) return row[key]
  for (var i = 0; i < D.o.length; i++) if (D.o[i][4] === key) return i
  return -1
}

/** the occasion an address asks for (`?occasion=<id>`), its "today" (`?today=YYYY-MM-DD`) */
export function occasionIn(D, search, now) {
  var q = {}
  search.replace(/[?&]([^=&]+)=([^&]*)/g, function (all, k, v) {
    q[k] = decodeURIComponent(v)
    return all
  })
  if (q.occasion)
    for (var i = 0; i < D.o.length; i++) if (D.o[i][0] === q.occasion) return { i: i, chosen: true }
  var day = /^(\d{4})-(\d\d)-(\d\d)$/.exec(q.today || '')
  if (day) now = new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]))
  return { i: todayOf(D, now), chosen: false }
}

/** a theme's CSS variables, light by default and dark in dark mode, as a style page's */
export function themeCss(D, n) {
  var t = D.t[n]
  var roles = ['ground', 'surface', 'text', 'muted', 'primary', 'accent', 'accent2', 'line']
  var set = function (hex) {
    var out = ''
    for (var i = 0; i < 8; i++) out += '--s-' + roles[i] + ':#' + hex.substr(i * 6, 6) + ';'
    return out
  }
  var shared =
    '--s-font-display:' +
    D.F[t[2]][0] +
    ';--s-weight-display:' +
    t[3] +
    ';--s-font-body:' +
    D.F[t[4]][0] +
    ';--s-weight-body:' +
    t[5] +
    ';--s-radius:' +
    t[6] +
    'px;--s-control:' +
    t[7] +
    'px;--s-line-w:' +
    t[8] +
    'px;--s-rule:' +
    t[8] +
    'px solid;--s-rule-width:' +
    t[8] +
    'px;--s-rule-style:solid;'
  return (
    ':root{' +
    shared +
    set(t[0]) +
    'color-scheme:light}' +
    '@media (prefers-color-scheme:dark){:root:not([data-theme=light]){' +
    set(t[1]) +
    'color-scheme:dark}}:root[data-theme=dark]{' +
    set(t[1]) +
    'color-scheme:dark}'
  )
}

/** applies the address's or today's occasion, and gives the page `gladofficeToday` */
function start(D, w) {
  var d = w.document
  var r = d.documentElement
  var SHAPES = ['sharp', 'soft', 'pill', 'ink', 'brutal', 'paper', 'sketchy', 'pixel', 'glass']
  var style = null
  var fonts = {}
  var api = { D: D, i: -1, chosen: false }
  api.show = function (i, chosen) {
    var o = D.o[i]
    if (!o) return
    var t = D.t[o[3]]
    api.i = i
    api.chosen = !!chosen
    r.setAttribute('data-today', o[0])
    r.setAttribute('data-today-shape', SHAPES[t[9]])
    if (!style) {
      style = d.createElement('style')
      style.id = 'today-theme'
      d.head.appendChild(style)
    }
    style.textContent = themeCss(D, o[3])
    for (var k = 2; k <= 4; k += 2) {
      var slug = D.F[t[k]][1]
      if (slug && !fonts[slug]) {
        var link = d.createElement('link')
        link.rel = 'stylesheet'
        link.href = D.b + 'f/' + slug + '.css'
        d.head.appendChild(link)
        fonts[slug] = 1
      }
    }
    api.band()
  }
  /** fills the occasion line (Today's style, The occasion line) */
  api.band = function () {
    var o = D.o[api.i]
    var band = d.querySelector('.today')
    if (!o || !band) return
    var pattern = band.getAttribute(api.chosen ? 'data-showing' : 'data-today-is')
    band.querySelector('.today-name').textContent = pattern.replace('{name}', o[1])
    var id = encodeURIComponent(o[2])
    band.querySelector('.today-preview').href = D.p.replace('ID', id)
    band.querySelector('.today-use').href = D.s.replace('ID', id)
    var pic = band.querySelector('.today-pic')
    if (pic) {
      pic.hidden = !o[5]
      if (o[5]) pic.src = D.u + o[2] + '.webp'
    }
    band.hidden = false
  }
  w.gladofficeToday = api
  var pick = occasionIn(D, w.location.search, new Date())
  if (pick.i >= 0) api.show(pick.i, pick.chosen)
}

/** the script of a language: the data and the functions above */
export function todayScript(D) {
  return (
    '(function(){var todayOf=' +
    todayOf +
    ';var occasionIn=' +
    occasionIn +
    ';var themeCss=' +
    themeCss +
    ';var start=' +
    start +
    ';try{start(' +
    JSON.stringify(D).replace(/</g, '\\u003c') +
    ',window)}catch(e){}})()\n'
  )
}

/** the inline script after the occasion line: fills it before the first paint */
export const TODAY_BAND = 'window.gladofficeToday&&window.gladofficeToday.band()'
