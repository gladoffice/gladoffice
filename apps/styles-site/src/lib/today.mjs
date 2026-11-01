// SPDX-License-Identifier: Apache-2.0
/**
 * Today's style (docs/spec/styles-site.md, Today's style): which occasion a day shows, the
 * small table and script inlined in the head of Home and the calendar, each occasion's theme
 * stylesheet, and the calendar's data.
 *
 * `pickToday` and `start` run in the browser: the build writes their source into the inline
 * script (`todayHead`), so they are plain ES5, use nothing from outside but each other, and
 * the tests call the very functions that ship.
 */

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
 * most international (the data lists Western Easter and US Thanksgiving first; Vesak has one
 * date a year, the United Nations').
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
 * The movable occasion each day of `years` ([first, last]) shows on Home,
 * `{ year: { MMDD: id } }`: the earlier in MOVABLE_ORDER wins, then the earlier in `ids` (the
 * occasions that have a theme).
 * @param {Dates} dates
 * @param {string[]} ids
 * @param {[number, number]} years
 * @returns {Record<string, Record<string, string>>}
 */
export function movableDays(dates, ids, years) {
  const rank = (/** @type {string} */ id) => {
    const i = MOVABLE_ORDER.indexOf(id)
    return i < 0 ? MOVABLE_ORDER.length + ids.indexOf(id) : i
  }
  /** @type {Record<string, Record<string, string>>} */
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
        if (now === undefined || rank(id) < rank(now)) row[key] = id
      }
    }
  }
  return out
}

/**
 * The calendar's movable dates (The calendar): per occasion one entry per year from `y0`,
 * `"MMDD"`, `"MMDD,MMDD"` or `""`, every date of the occasion.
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

// --- each occasion's theme stylesheet -----------------------------------------------------

const ROLES = ['ground', 'surface', 'text', 'muted', 'primary', 'accent', 'accent2', 'line']

/**
 * What each shape language sets beside the theme's measures (Today's style, shape language):
 * borders, shadows, the link style and the few shape-only touches, all as variables the
 * site's CSS reads under `[data-today]`.
 * @type {Record<string, Record<string, string>>}
 */
const SHAPE_VARS = {
  sharp: { border: '1px solid var(--l)' },
  soft: { border: '1px solid transparent', shadow: '0 8px 24px var(--soft)', link: 'none' },
  pill: { border: '1px solid transparent', shadow: '0 2px 6px var(--soft)', link: 'none' },
  ink: { border: 'max(2px, var(--today-line)) solid var(--t)', 'link-thickness': '3px' },
  brutal: {
    border: '3px solid var(--t)',
    shadow: '4px 4px 0 var(--t)',
    'link-thickness': '3px',
    'hover-bg': 'var(--a2)',
    'hover-fg': 'var(--g)',
    'tab-hover-shadow': '4px 4px 0 var(--t)',
  },
  paper: { border: '1px solid var(--m)', shadow: '0 1px 2px var(--soft)' },
  sketchy: {
    border: '2px solid var(--t)',
    'link-style': 'wavy',
    'link-thickness': '1.5px',
    'sketch-radius': '255px 15px 225px 15px / 15px 225px 15px 255px',
  },
  pixel: {
    border: '2px solid var(--t)',
    shadow: '2px 2px 0 var(--t)',
    control: '0px',
    radius: '0px',
    'link-style': 'dotted',
    'link-thickness': '2px',
    'tab-hover-shadow': '2px 2px 0 var(--t)',
  },
  glass: {
    border: '1px solid color-mix(in srgb, var(--t) 18%, transparent)',
    shadow: '0 8px 32px var(--soft)',
    'link-color': 'color-mix(in srgb, currentColor 40%, transparent)',
    'band-bg': 'color-mix(in srgb, var(--p) 72%, transparent)',
    blur: 'blur(16px)',
  },
}

/** a CSS string that JSON reads back (the line's script parses it) */
const cssString = (/** @type {string} */ text) => JSON.stringify(text)

/**
 * An occasion's theme stylesheet, `/styles/t/<hash>/<id>.css` (and `<MMDD>.css` for a
 * fixed date): the faces from the font site,
 * the `--s-*` variables in both schemes (as a style page's), the shape language's `--today-*`
 * and, for the occasion line, its template, thumbnail and name in every site language.
 * @param {{
 *   theme: { light: Record<string, string>, dark: Record<string, string>, display: { weight: number },
 *     body: { weight: number }, radius: number, control: number, line: number, shape: string },
 *   id: string, display: string, body: string, fonts: string[], template: string, thumb: boolean,
 *   names: Record<string, string>
 * }} o
 */
export function themeSheet(o) {
  const t = o.theme
  const set = (/** @type {Record<string, string>} */ c) =>
    ROLES.map((r) => `--s-${r}:${c[r]};`).join('')
  const shape = Object.entries(SHAPE_VARS[t.shape] ?? {})
    .map(([k, v]) => `--today-${k}:${v};`)
    .join('')
  const names = Object.entries(o.names)
    .map(([lang, name]) => `--today-name-${lang}:${cssString(name)};`)
    .join('')
  return (
    o.fonts.map((url) => `@import url(${JSON.stringify(url)});\n`).join('') +
    `:root{--s-font-display:${o.display};--s-weight-display:${t.display.weight};` +
    `--s-font-body:${o.body};--s-weight-body:${t.body.weight};--s-radius:${t.radius}px;` +
    `--s-control:${t.control}px;--s-line-w:${t.line}px;--s-rule:${t.line}px solid;` +
    `--s-rule-width:${t.line}px;--s-rule-style:solid;--today-shape:${t.shape};${shape}` +
    `--today-id:${cssString(o.id)};--today-template:${cssString(o.template)};--today-thumb:${o.thumb ? 1 : 0};${names}` +
    `${set(t.light)}color-scheme:light}\n` +
    `@media (prefers-color-scheme:dark){:root:not([data-theme=light]){${set(t.dark)}color-scheme:dark}}\n` +
    `:root[data-theme=dark]{${set(t.dark)}color-scheme:dark}\n`
  )
}

// --- in the browser -----------------------------------------------------------------------
// T: { b: the theme stylesheets' folder (`<id>.css` per occasion, `<MMDD>.css` per fixed
//      date), m: { year: { MMDD: id } }, the movable occasions of the build's year and the next }

/**
 * The stylesheet a page shows, by its name: `?occasion=<id>` (chosen), else the local day's
 * (`?today=YYYY-MM-DD` for another day): a movable occasion's id, else the fixed date's MMDD.
 * @returns {{ key: string, chosen: boolean }}
 */
export function pickToday(T, now, search) {
  var asked = /[?&]occasion=([a-z0-9-]{1,80})(?:&|$)/.exec(search)
  if (asked) return { key: asked[1], chosen: true }
  var day = /[?&]today=(\d{4})-(\d\d)-(\d\d)/.exec(search)
  if (day) now = new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]))
  var m = now.getMonth() + 1
  var d = now.getDate()
  var key = (m < 10 ? '0' : '') + m + (d < 10 ? '0' : '') + d
  var row = T.m[now.getFullYear()]
  return { key: row && row[key] ? row[key] : key, chosen: false }
}

/**
 * Applies the pick before the first paint: `data-today` on <html> and the theme's
 * stylesheet written into the head, so the page waits for it; gives the page
 * `gladofficeToday` (`show` swaps to another occasion once its sheet has loaded, `band`
 * fills the occasion line from the sheet's variables, or takes `data-today` away when no
 * sheet answered: an unknown occasion, a day without a theme).
 */
function start(T, w) {
  var d = w.document
  var r = d.documentElement
  var api = { T: T, id: null, chosen: false }
  api.band = function () {
    var band = d.querySelector('.today')
    if (!band || !api.id) return
    var s = w.getComputedStyle(r)
    var read = function (name) {
      var raw = s.getPropertyValue(name).trim()
      try {
        return raw ? JSON.parse(raw) : ''
      } catch (e) {
        return ''
      }
    }
    var id = read('--today-id')
    var name = read('--today-name-' + band.getAttribute('data-lang')) || read('--today-name-en')
    var template = read('--today-template')
    if (!id || !name || !template) {
      r.removeAttribute('data-today')
      api.id = null
      return
    }
    r.setAttribute('data-today', id)
    api.id = id
    var pattern = band.getAttribute(api.chosen ? 'data-showing' : 'data-today-is')
    band.querySelector('.today-name').textContent = pattern.replace('{name}', name)
    var ref = encodeURIComponent(template)
    band.querySelector('.today-preview').href = band.getAttribute('data-preview').replace('ID', ref)
    band.querySelector('.today-use').href = band.getAttribute('data-use').replace('ID', ref)
    var pic = band.querySelector('.today-pic')
    var thumb = s.getPropertyValue('--today-thumb').trim() === '1'
    if (pic) {
      pic.hidden = !thumb
      if (thumb) pic.src = band.getAttribute('data-thumbs') + template + '.webp'
    }
    band.hidden = false
  }
  var mark = function (key, chosen) {
    api.id = key
    api.chosen = chosen
    r.setAttribute('data-today', key)
  }
  api.show = function (id, chosen) {
    var old = d.getElementById('today-theme')
    var link = d.createElement('link')
    link.rel = 'stylesheet'
    link.href = T.b + id + '.css'
    link.onload = function () {
      if (old) old.parentNode.removeChild(old)
      link.id = 'today-theme'
      mark(id, !!chosen)
      api.band()
    }
    link.onerror = function () {
      link.parentNode.removeChild(link)
    }
    d.head.appendChild(link)
  }
  w.gladofficeToday = api
  var pick = pickToday(T, new Date(), w.location.search)
  mark(pick.key, pick.chosen)
  d.write('<link rel="stylesheet" id="today-theme" href="' + T.b + pick.key + '.css">')
}

/** the inline head script: the table and the functions above */
export function todayHead(T) {
  return (
    '(function(){var pickToday=' +
    pickToday +
    ';var start=' +
    start +
    ';try{start(' +
    JSON.stringify(T).replace(/</g, '\\u003c') +
    ',window)}catch(e){}})()'
  )
}

/** the inline script after the occasion line: fills it before the first paint */
export const TODAY_BAND = 'window.gladofficeToday&&window.gladofficeToday.band()'
