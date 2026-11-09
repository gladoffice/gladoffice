// SPDX-License-Identifier: Apache-2.0
/**
 * The measured part of the design review (docs/spec/ai.md, Design review): the fact check of
 * the pages' text against the user's words, and the measures a review round is judged by.
 * Pure and English-light: numbers, dates, URLs, platforms and offer words, compared by value.
 * The scanner does not decide; the model judges each item (a fair rewording stays).
 * No imports: the CLI bundles this file as it is.
 */

interface FactItem {
  /** 0-based page */
  page: number
  type: string
  value: string
  /** the text around it */
  context: string
}
interface MissingFact {
  type: string
  value: string
}
interface FactCheck {
  notInBrief: FactItem[]
  missing: MissingFact[]
}
interface ReviewMeasures {
  errors: number
  notInBrief: number
  missing: number
  /** errors + notInBrief + 2 × missing: a version is better when it is lower */
  badness: number
}

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
]
const MONTH =
  '\\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b\\.?'
const monthIndex = (word: string) =>
  MONTHS.findIndex((m) => m.startsWith(word.toLowerCase().replace(/\.$/, '').slice(0, 3)))
const PLATFORMS = [
  'ios',
  'android',
  'web app',
  'desktop',
  'macos',
  'mac',
  'windows',
  'linux',
  'tablet',
  'ipad',
  'iphone',
  'apple watch',
  'chromebook',
]
const OFFERS = [
  'free',
  'unlimited',
  'waitlist',
  'wait list',
  'discount',
  'guarantee',
  'cancel anytime',
  'trial',
  'annual',
  'annually',
  'billed',
  'early access',
  'lifetime',
  'invite-only',
  'refund',
  'no credit card',
  'founding',
  'exclusive',
  'storage',
  'encrypted',
  'encryption',
]
const UNIT =
  '(?:%|percent|gb|mb|tb|kb|h|hrs?|hours?|min|mins|minutes?|s|sec|seconds?|days?|weeks?|months?|years?|yrs?|users?|seats?|devices?|teams?|notes?|members?|projects?|people|x|×|km|m|ft|mi|miles?|°)'
const DOMAIN = '\\b[a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.(?:com|org|net|io|app|co|dev)\\b'

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[‐‑‒–—-]/g, '-')
    .replace(/\s+/g, ' ')
const wordsOf = (s: string) => new Set(norm(s).match(/\p{L}[\p{L}'-]*/gu) ?? [])
const stem = (w: string) => w.replace(/ies$/, 'y').replace(/(es|s)$/, '')
const STOP = new Set([
  'with',
  'the',
  'and',
  'for',
  'from',
  'across',
  'into',
  'your',
  'their',
  'that',
  'this',
  'per',
  'its',
  'are',
  'not',
  'any',
  'all',
  'one',
  'out',
  'over',
])

interface Found {
  value: number
  raw: string
  unit: string
  money: boolean
  index: number
}
/** The numbers of a text with their units and currencies. */
function numbers(text: string): Found[] {
  const out: Found[] = []
  const re = new RegExp(
    `([$€£¥])?[ \\u00a0]?(\\d[\\d,]*(?:\\.\\d+)?)(?:[ \\u00a0]?(${UNIT})(?![a-z]))?(?![\\w.]*\\.[a-z])`,
    'gi',
  )
  for (const m of text.matchAll(re)) {
    // digits inside a word (harbor2go) are no fact
    if (/[a-z]/i.test(text[m.index - 1] ?? '') && !m[1]) continue
    out.push({
      value: +m[2]!.replace(/,/g, ''),
      raw: m[0].trim(),
      unit: (m[3] ?? '').toLowerCase(),
      money: !!m[1],
      index: m.index,
    })
  }
  return out
}

/** The facts the user gave that the pages should show: prices, dates, URLs, quoted names, tiers, listed items. */
function givenFacts(given: string) {
  const facts: { type: string; value: string; num?: number; month?: number; year?: number }[] = []
  for (const m of given.matchAll(/[$€£¥]\s?(\d[\d,]*(?:\.\d+)?)/g))
    facts.push({ type: 'price', value: m[0], num: +m[1]!.replace(/,/g, '') })
  for (const m of given.matchAll(new RegExp(`${MONTH}\\s*,?\\s*(\\d{4})`, 'gi')))
    facts.push({ type: 'date', value: m[0], month: monthIndex(m[1]!), year: +m[2]! })
  for (const m of given.matchAll(new RegExp(DOMAIN, 'gi'))) facts.push({ type: 'url', value: m[0] })
  for (const m of given.matchAll(/["“]([^"”]{2,40})["”]|(?:^|\s)'([^']{2,40})'/g))
    facts.push({ type: 'name', value: (m[1] ?? m[2])! })
  for (const m of given.matchAll(/\b([A-Z][a-z]+):?\s+[$€£¥]\d/g))
    facts.push({ type: 'tier', value: m[1]! })
  for (const m of given.matchAll(/\(([^()]+)\)/g))
    for (const item of m[1]!.split(',')) {
      const value = item.trim()
      if (value && !/[$€£¥]\d|\d{4}/.test(value)) facts.push({ type: 'item', value })
    }
  return facts
}

/**
 * The fact check (docs/spec/ai.md, Design review): what the pages state that the given text
 * does not (`notInBrief`) and what the given text states that no page shows (`missing`).
 * `pages` is each page's visible text; `given` the user's words.
 */
export function factCheck(pages: readonly string[], given: string): FactCheck {
  const brief = norm(given)
  const briefNumbers = new Set(numbers(given).map((n) => n.value))
  for (const m of given.matchAll(/\b(\d{4})\b/g)) briefNumbers.add(+m[1]!)
  const briefMonths = new Set(
    [...given.matchAll(new RegExp(MONTH, 'gi'))].map((m) => monthIndex(m[1]!)),
  )
  const notInBrief: FactItem[] = []
  const seen = new Set<string>()
  const add = (page: number, type: string, value: string, text: string, index: number) => {
    const key = `${type}|${value.toLowerCase()}`
    if (seen.has(key)) return
    seen.add(key)
    const context = text
      .slice(Math.max(0, index - 30), index + value.length + 30)
      .replace(/\s+/g, ' ')
      .trim()
    notInBrief.push({ page, type, value, context })
  }
  pages.forEach((raw, page) => {
    // page counters ("02 / 06") and list numbers ("01") are enumerations, not facts
    let text = raw.replace(/\b\d{1,2}\s*\/\s*\d{1,2}\b/g, ' ').replace(/(^|\n)\s*0\d\b/g, '$1')
    for (const m of text.matchAll(
      /\d{1,3}(?:\.\d+)? ?° ?(?:\d{1,2}(?:\.\d+)? ?['′’] ?)?(?:\d{1,2}(?:\.\d+)? ?["″] ?)?[NSEW]\b/g,
    )) {
      add(page, 'coordinates', m[0].trim(), text, m.index)
      text = text.replace(m[0], ' '.repeat(m[0].length))
    }
    const flat = norm(text)
    for (const n of numbers(text)) {
      if (briefNumbers.has(n.value) || /^0\d$/.test(n.raw)) continue
      const year = n.value >= 1900 && n.value <= 2100 && !n.unit && !n.money
      add(page, n.money ? 'price' : year ? 'year' : 'number', n.raw, text, n.index)
    }
    for (const m of text.matchAll(/\b\d{1,2}:\d{2}\b/g))
      if (!brief.includes(m[0])) add(page, 'time', m[0], text, m.index)
    for (const m of text.matchAll(new RegExp(MONTH, 'gi'))) {
      // the verb "may"
      if (m[1]!.toLowerCase() === 'may' && !/\d/.test(text.slice(m.index, m.index + 12))) continue
      if (!briefMonths.has(monthIndex(m[1]!))) add(page, 'month', m[0], text, m.index)
    }
    for (const m of text.matchAll(new RegExp(`${DOMAIN}(?:/\\S*)?`, 'gi')))
      if (!brief.includes(norm(m[0]).replace(/\/$/, ''))) add(page, 'url', m[0], text, m.index)
    for (const m of text.matchAll(/[\w.+-]+@[\w-]+\.[\w.]+/g))
      if (!brief.includes(norm(m[0]))) add(page, 'email', m[0], text, m.index)
    for (const [list, type] of [
      [PLATFORMS, 'platform'],
      [OFFERS, 'offer'],
    ] as const)
      for (const word of list) {
        const re = new RegExp(`\\b${word.replace(/ /g, '\\s+')}\\b`, 'i')
        const m = re.exec(flat)
        if (m && !re.test(brief)) add(page, type, word === 'ios' ? 'iOS' : word, flat, m.index)
      }
    const first = /\bfirst\s+\d+\b/.exec(flat)
    if (first && !brief.includes(first[0])) add(page, 'offer', first[0], flat, first.index)
  })

  const all = pages.map(norm)
  const joined = all.join('\n')
  const pageNumbers = new Set(pages.flatMap((t) => numbers(t).map((n) => n.value)))
  const missing: MissingFact[] = []
  for (const fact of givenFacts(given)) {
    let shown: boolean
    if (fact.type === 'price') shown = pageNumbers.has(fact.num!)
    else if (fact.type === 'date')
      shown = all.some(
        (t) =>
          [...t.matchAll(new RegExp(MONTH, 'gi'))].some((m) => monthIndex(m[1]!) === fact.month) &&
          (t.includes(String(fact.year)) || t.includes(`'${String(fact.year).slice(2)}`)),
      )
    else if (fact.type === 'item') {
      const ws = [...wordsOf(fact.value)].filter((w) => w.length >= 4 && !STOP.has(w)).map(stem)
      shown =
        !ws.length ||
        all.some((t) => {
          const tw = [...wordsOf(t)].map(stem)
          return (
            ws.filter((w) => tw.some((x) => x.startsWith(w))).length >= Math.ceil(ws.length * 0.75)
          )
        })
    } else shown = joined.includes(norm(fact.value))
    if (!shown && !missing.some((m) => m.type === fact.type && m.value === fact.value))
      missing.push({ type: fact.type, value: fact.value })
  }
  return { notInBrief, missing }
}

/** What `pageTexts` reads of an element: a text, a table's cells, a group's children. */
interface TextHolder {
  type: string
  hidden?: boolean
  text?: string
  children?: TextHolder[]
  rows?: { cells: { text: string }[] }[]
}
/** Each page's visible text, for the fact check. */
export function pageTexts(doc: { pages: { elements: TextHolder[] }[] }): string[] {
  const walk = (elements: TextHolder[], texts: string[]) => {
    for (const el of elements) {
      if (el.hidden) continue
      if (el.type === 'text' && el.text) texts.push(el.text)
      if (el.type === 'table')
        for (const row of el.rows ?? []) for (const cell of row.cells) texts.push(cell.text)
      if (el.type === 'group') walk(el.children ?? [], texts)
    }
    return texts
  }
  return doc.pages.map((page) => walk(page.elements, []).join('\n'))
}

/** The measures a review round is judged by (docs/spec/ai.md, Design review). */
export function reviewMeasures(input: { errors: number; facts: FactCheck }): ReviewMeasures {
  const notInBrief = input.facts.notInBrief.length
  const missing = input.facts.missing.length
  return {
    errors: input.errors,
    notInBrief,
    missing,
    badness: input.errors + notInBrief + 2 * missing,
  }
}

/**
 * Keep the better version (docs/spec/ai.md, Design review): the lower total badness wins;
 * only on equal badness does the vision model's blind preference decide, and without one the
 * earlier version stays.
 */
export function keepFixes(
  before: ReviewMeasures,
  after: ReviewMeasures,
  prefer?: 'before' | 'after',
): boolean {
  if (after.badness !== before.badness) return after.badness < before.badness
  return prefer === 'after'
}

/** a word's edges in any script (`\b` knows only ASCII letters: "método" ends in "todo") */
const W0 = String.raw`(?<![\p{L}\p{N}_])`
const W1 = String.raw`(?![\p{L}\p{N}_])`

/**
 * Visible text that is a note to the maker, not content (docs/spec/ai.md, Design review):
 * "insert photo", "add image here", "picture frame", "placeholder", an image prompt, lorem
 * ipsum, template braces, in any case, as whole words in any script. A frame's label names
 * its content and passes. TODO and TBD are `LEFTOVER_MARK`.
 */
export const LEFTOVER_TEXT = new RegExp(
  [
    String.raw`${W0}insert\s+(?:[\p{L}\p{N}_]+\s+){0,2}(?:photos?|images?|pictures?|logos?|screenshots?|illustrations?|graphics?|videos?|icons?|maps?|charts?)${W1}`,
    String.raw`${W0}(?:add|place|drop|put|paste|upload)\s+(?:an?\s+|the\s+|your\s+)?(?:photo|image|picture|logo|screenshot|illustration|graphic)\s+(?:here|of)${W1}`,
    String.raw`${W0}(?:photo|image|picture|logo|screenshot)\s+(?:frame|placeholder|goes\s+here|here)${W1}`,
    String.raw`${W0}placeholder${W1}`,
    String.raw`${W0}generate:`,
    String.raw`${W0}image\s+prompt${W1}`,
    String.raw`${W0}lorem${W1}`,
    String.raw`${W0}ipsum${W1}`,
    String.raw`\{\{|\}\}`,
  ].join('|'),
  'iu',
)

/**
 * A maker's mark, TODO or TBD: in capitals as a whole word, on a line that is not set in
 * capitals (Spanish and Portuguese "todo", "TODO EL DÍA", "método" are content).
 */
export const LEFTOVER_MARK = new RegExp(String.raw`${W0}(?:TODO|TBD)${W1}`, 'u')

/** the words that make a text a note to the maker (`LEFTOVER_TEXT`, `LEFTOVER_MARK`), if any */
export function leftoverIn(text: string): string | undefined {
  const m = LEFTOVER_TEXT.exec(text)
  if (m) return m[0]
  for (const line of text.split('\n')) {
    const mark = /\p{Ll}/u.test(line) ? LEFTOVER_MARK.exec(line) : null
    if (mark) return mark[0]
  }
  return undefined
}
