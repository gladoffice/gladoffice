// SPDX-License-Identifier: Apache-2.0
/**
 * The measured part of the design review (docs/spec/ai.md, Design review): the fact check of
 * the pages' text against the user's words, and the measures a review round is judged by.
 * Pure and English-light: numbers, dates, URLs, platforms, offer words and common claims,
 * compared by value.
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
/**
 * Claims that need the user's word, each as every way English and Chinese say it: a page may
 * be in the other language than the brief. The second pattern is what else supports the claim.
 */
const CLAIMS: readonly (readonly [RegExp, RegExp?])[] = [
  [/\bin[- ]stores?\b|店内|店內|门店|門店|到店/i, /\b(?:shops?|stores?)\b|商店|店铺|店鋪/i],
  [/\bonline\b|线上|線上|在线|在線/i, /https?:|\bweb(?:site| app)?\b|网站|網站|网店|網店/i],
  [/\b(?:shipping|delivery|we deliver)\b|配送|送货|送貨|包邮|包郵/i, /\b(?:ships?|delivers?)\b/i],
  [/\b(?:worldwide|globally|around the world)\b|全球/i],
  [/\bnationwide\b|全国|全國/i, /\bworldwide\b|全球/i],
  [/\baward[- ]winning\b|获奖|獲獎/i, /\bawards?\b|奖|獎/i],
  [/\bbest[- ]?sell(?:ers?|ing)\b|热销|熱銷|畅销|暢銷/i],
  [
    /(?:#|\bno\. ?)1\b|\bnumber one\b|\bworld's (?:first|best|leading)\b|\b(?:industry|market)[- ]leading\b|(?:业界|業界|行业|行業)(?:领先|領先|第一)/i,
  ],
  [
    /\b(?:trusted|loved) by\b|\b(?:hundreds|thousands|millions) of\b|数百万|數百萬|成千上万|成千上萬/i,
  ],
  [/\b(?:certified|certification)\b|认证|認證/i],
  [/\borganic(?:ally)?\b|有机|有機/i],
  [/\b(?:sustainabl[ey]|eco-friendly|carbon[- ]neutral)\b|环保|環保|可持续|可持續/i],
  [/\bhand[- ]?(?:made|crafted)\b|手工|手作/i, /\bby hand\b/i],
  [/\b(?:clinically|scientifically) (?:proven|tested)\b|临床验证|臨床驗證|科学验证|科學驗證/i],
  [
    /\blimited (?:edition|time|offer|seats|places|spots)\b|\bwhile (?:stocks?|supplies) lasts?\b|限量|限时|限時/i,
  ],
  [/\bfamily[- ](?:owned|run)\b|家族经营|家族經營/i],
]
const UNIT =
  '(?:%|percent|gb|mb|tb|kb|h|hrs?|hours?|min|mins|minutes?|s|sec|seconds?|days?|weeks?|months?|years?|yrs?|users?|seats?|devices?|teams?|notes?|members?|projects?|people|x|×|km|m|ft|mi|miles?|°|t|tonnes?|tons?|kg)'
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
  /** what the number may mean: two readings when a lone "2,140" or "45.000" could be either */
  values: number[]
  raw: string
  unit: string
  money: boolean
  index: number
}
/** the decimal mark a text uses, when it shows one unambiguously */
type Decimal = ',' | '.' | undefined

const SPACE = '[ \\u00a0\\u202f]'
const CURRENCY = '[$€£¥]'
/** thousands grouped by a comma, dot, space, no-break or narrow no-break space or apostrophe */
const DIGITS = `\\d{1,3}(?:[,. \\u00a0\\u202f'’]\\d{3})+(?:[.,]\\d+)?|\\d+(?:[.,]\\d+)?`
const NUMBER = () =>
  new RegExp(
    `(${CURRENCY})?${SPACE}?(?<![\\p{L}\\d.,])(${DIGITS})(?!\\d)(?:${SPACE}?(${UNIT})(?!\\p{L}))?` +
      `(?:${SPACE}?(${CURRENCY})(?!${SPACE}?\\d))?(?![\\w.]*\\.[a-z])`,
    'giu',
  )

/** The mark of a number that can only be a decimal mark, if any. */
function decimalMark(digits: string): Decimal {
  const marks = digits.match(/[.,]/g) ?? []
  if (!marks.length) return undefined
  const last = marks.at(-1) as ',' | '.'
  if (new Set(marks).size === 2) return last
  if (marks.length > 1) return undefined
  const after = digits.length - digits.indexOf(last) - 1
  return after !== 3 || /[ \u00a0\u202f'’]/.test(digits) || /^0[.,]/.test(digits) ? last : undefined
}

/** The decimal mark a text shows unambiguously most often ("11,3" → comma). */
function decimalOf(text: string): Decimal {
  const votes = { ',': 0, '.': 0 }
  for (const m of text.matchAll(NUMBER())) {
    const mark = decimalMark(m[2]!)
    if (mark) votes[mark]++
  }
  return votes[','] === votes['.'] ? undefined : votes[','] > votes['.'] ? ',' : '.'
}

/** The readings of a number's digits; a lone mark before three digits follows the text's convention. */
function readings(digits: string, decimal: Decimal): number[] {
  const plain = digits.replace(/[ \u00a0\u202f'’]/g, '')
  const as = (mark: Decimal) => {
    const other = mark === ',' ? '.' : ','
    return +plain.split(other).join('').replace(',', '.')
  }
  const marks = plain.match(/[.,]/g) ?? []
  if (!marks.length) return [+plain]
  const sure = decimalMark(digits)
  if (sure) return [as(sure)]
  if (marks.length > 1) return [+plain.replace(/[.,]/g, '')]
  const mark = marks[0] as ',' | '.'
  if (decimal) return [decimal === mark ? as(mark) : +plain.replace(mark, '')]
  return [+plain.replace(mark, ''), as(mark)]
}

/** The numbers of a text with their units and currencies. */
function numbers(text: string, decimal: Decimal = decimalOf(text)): Found[] {
  const out: Found[] = []
  for (const m of text.matchAll(NUMBER()))
    out.push({
      values: readings(m[2]!, decimal),
      raw: m[0].trim(),
      unit: (m[3] ?? '').toLowerCase(),
      money: !!(m[1] || m[4]),
      index: m.index,
    })
  return out
}

const NUMBER_WORDS = 'zero one two three four five six seven eight nine ten eleven twelve'.split(
  ' ',
)

/** Common words that tell Latin-script languages apart. */
const LATIN_WORDS: Record<string, string> = {
  en: 'the and of to with is are our your we for this from by at it',
  pt: 'em do da dos das com para uma não os ao pelo pela mais nos são',
  es: 'el los las del y con más al es está muy sus',
  fr: 'le les des du et pour avec une est sur dans nous vous au aux',
  de: 'der die das und mit für ist ein eine den dem von zu auf wir nicht',
  it: 'il gli della delle per che di sono nel alla anche',
  nl: 'het een van voor met op zijn wij niet ook',
}
const SCRIPTS = [
  'Latin',
  'Han',
  'Hiragana',
  'Katakana',
  'Hangul',
  'Cyrillic',
  'Arabic',
  'Hebrew',
  'Greek',
  'Thai',
  'Devanagari',
]
/**
 * A cheap guess at a text's language: its dominant script, and for Latin script a vote of
 * common words ("Latin" alone when unsure).
 */
function languageOf(text: string): string {
  const counts = SCRIPTS.map(
    (name) => (text.match(new RegExp(`\\p{Script=${name}}`, 'gu')) ?? []).length,
  )
  const kana = counts[2]! + counts[3]!
  const top = SCRIPTS[counts.indexOf(Math.max(...counts))]!
  if (top !== 'Latin') return kana && (top === 'Han' || kana >= counts[1]!) ? 'Japanese' : top
  const words = norm(text).match(/\p{L}+/gu) ?? []
  const votes = Object.entries(LATIN_WORDS)
    .map(([lang, list]) => {
      const set = new Set(list.split(' '))
      return [lang, words.filter((w) => set.has(w)).length] as const
    })
    .sort((a, b) => b[1] - a[1])
  return votes[0]![1] >= 2 && votes[0]![1] > votes[1]![1] ? `Latin:${votes[0]![0]}` : 'Latin'
}
/** Whether two texts are surely in different languages. */
function otherLanguage(a: string, b: string): boolean {
  const [x, y] = [languageOf(a), languageOf(b)]
  return x.split(':')[0] !== y.split(':')[0] || (x !== 'Latin' && y !== 'Latin' && x !== y)
}

/** The facts the user gave that the pages should show: prices, dates, URLs, quoted names, tiers, listed items. */
function givenFacts(given: string, decimal: Decimal) {
  const facts: { type: string; value: string; nums?: number[]; month?: number; year?: number }[] =
    []
  for (const n of numbers(given, decimal))
    if (n.money) facts.push({ type: 'price', value: n.raw, nums: n.values })
  for (const m of given.matchAll(new RegExp(`${MONTH}\\s*,?\\s*(\\d{4})`, 'gi')))
    facts.push({ type: 'date', value: m[0], month: monthIndex(m[1]!), year: +m[2]! })
  for (const m of given.matchAll(new RegExp(DOMAIN, 'gi'))) facts.push({ type: 'url', value: m[0] })
  for (const m of given.matchAll(/["“]([^"”]{2,40})["”]|(?:^|\s)'([^']{2,40})'/g))
    facts.push({ type: 'name', value: (m[1] ?? m[2])! })
  for (const m of given.matchAll(/\b([A-Z][a-z]+):?\s+[$€£¥]\d/g))
    facts.push({ type: 'tier', value: m[1]! })
  for (const m of given.matchAll(/\(([^()]+)\)/g))
    // a list comma, not one inside a number ("2,140 items")
    for (const item of m[1]!.split(/,(?!\d)/)) {
      const value = item.trim()
      if (value && !/[$€£¥]\d|\d{4}/.test(value)) facts.push({ type: 'item', value })
    }
  return facts
}

/**
 * The fact check (docs/spec/ai.md, Design review): what the pages state that the given text
 * does not (`notInBrief`) and what the given text states that no page shows (`missing`).
 * `pages` is each page's visible text; `given` the user's words. Numbers are compared by
 * value, whatever their grouping, decimal mark, currency place or spacing; pages in another
 * language than the given text are checked for language-independent facts only.
 */
export function factCheck(pages: readonly string[], given: string): FactCheck {
  const brief = norm(given)
  const briefDecimal = decimalOf(given)
  const pageDecimal = decimalOf(pages.join('\n'))
  const foreign = otherLanguage(given, pages.join('\n'))
  const briefNumbers = new Set(numbers(given, briefDecimal).flatMap((n) => n.values))
  for (const m of given.matchAll(/\b(\d{4})\b/g)) briefNumbers.add(+m[1]!)
  for (const w of brief.match(/\p{L}+/gu) ?? []) {
    const i = NUMBER_WORDS.indexOf(w)
    if (i >= 0) briefNumbers.add(i)
  }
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
    // page counters ("02 / 06", "Slide 2 of 6") and list numbers ("01") are enumerations, not facts
    let text = raw
      .replace(/\b\d{1,2}\s*\/\s*\d{1,2}\b/g, ' ')
      .replace(/\b(?:slide|page)\s+\d{1,2}(?:\s+of\s+\d{1,2})?\b/gi, ' ')
      .replace(/(^|\n)\s*0\d\b/g, '$1')
    for (const m of text.matchAll(
      /\d{1,3}(?:\.\d+)? ?° ?(?:\d{1,2}(?:\.\d+)? ?['′’] ?)?(?:\d{1,2}(?:\.\d+)? ?["″] ?)?[NSEW]\b/g,
    )) {
      add(page, 'coordinates', m[0].trim(), text, m.index)
      text = text.replace(m[0], ' '.repeat(m[0].length))
    }
    const flat = norm(text)
    for (const n of numbers(text, pageDecimal)) {
      if (n.values.some((v) => briefNumbers.has(v)) || /^0\d$/.test(n.raw)) continue
      // "first 50" is listed once, as an offer
      if (/\bfirst$/i.test(text.slice(0, n.index).trimEnd())) continue
      const year = n.values[0]! >= 1900 && n.values[0]! <= 2100 && !n.unit && !n.money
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
    for (const [claim, support] of CLAIMS) {
      const m = claim.exec(flat)
      if (m && !claim.test(brief) && !support?.test(brief)) add(page, 'claim', m[0], flat, m.index)
    }
    const first = /\bfirst\s+\d+\b/.exec(flat)
    if (first && !brief.includes(first[0])) add(page, 'offer', first[0], flat, first.index)
  })

  const all = pages.map(norm)
  const joined = all.join('\n')
  const pageNumbers = pages.map((t) => new Set(numbers(t, pageDecimal).flatMap((n) => n.values)))
  const onPage = (values: number[], page: number) => values.some((v) => pageNumbers[page]!.has(v))
  const missing: MissingFact[] = []
  for (const fact of givenFacts(given, briefDecimal)) {
    let shown: boolean
    if (fact.type === 'price') shown = pages.some((_, i) => onPage(fact.nums!, i))
    else if (fact.type === 'date')
      shown = all.some(
        (t) =>
          // month names are English: in another language the year stands for the date
          (foreign ||
            [...t.matchAll(new RegExp(MONTH, 'gi'))].some(
              (m) => monthIndex(m[1]!) === fact.month,
            )) &&
          (t.includes(String(fact.year)) || t.includes(`'${String(fact.year).slice(2)}`)),
      )
    else if (fact.type === 'item') {
      const nums = numbers(fact.value, briefDecimal).map((n) => n.values)
      // an item's numbers count as its words; in another language only they can be compared
      const ws = foreign
        ? []
        : [...wordsOf(fact.value)].filter((w) => w.length >= 4 && !STOP.has(w)).map(stem)
      const need = Math.ceil((ws.length + nums.length) * (foreign ? 1 : 0.75))
      shown =
        !need ||
        all.some((t, i) => {
          const tw = [...wordsOf(t)].map(stem)
          const hits =
            ws.filter((w) => tw.some((x) => x.startsWith(w))).length +
            nums.filter((values) => onPage(values, i)).length
          return hits >= need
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

/**
 * The critic's findings that count as errors in the badness: its errors and every `overlap`,
 * since text running into text is a defect at any size (docs/spec/ai.md, Design review).
 */
export function reviewErrors(issues: readonly { check: string; severity: string }[]): number {
  return issues.filter((i) => i.severity === 'error' || i.check === 'overlap').length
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
const W0 = String.raw`(?<![\p{L}\p{M}\p{N}_])`
const W1 = String.raw`(?![\p{L}\p{M}\p{N}_])`

/**
 * Visible text that is a note to the maker, not content (docs/spec/ai.md, Design review):
 * "insert photo", "add image here", "picture frame", "placeholder", an image prompt, lorem
 * ipsum, template braces, in any case, as whole words in any script. A frame's label names
 * its content and passes. TODO and TBD are `LEFTOVER_MARK`.
 */
export const LEFTOVER_TEXT = new RegExp(
  [
    String.raw`${W0}insert\s+(?:[\p{L}\p{M}\p{N}_]+\s+){0,2}(?:photos?|images?|pictures?|logos?|screenshots?|illustrations?|graphics?|videos?|icons?|maps?|charts?)${W1}`,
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

/** words that label an empty frame; inside a sentence they are copy ("a picture frame, a drawer handle") */
const LEFTOVER_LABEL = new RegExp(
  String.raw`^(?:(?:photo|image|picture|logo|screenshot)\s+(?:frame|placeholder|goes\s+here|here)|placeholder)$`,
  'iu',
)

/** the words that make a text a note to the maker (`LEFTOVER_TEXT`, `LEFTOVER_MARK`), if any */
export function leftoverIn(text: string): string | undefined {
  for (const m of text.matchAll(new RegExp(LEFTOVER_TEXT.source, 'giu'))) {
    if (!LEFTOVER_LABEL.test(m[0])) return m[0]
    // a label word inside a sentence: a line of six words or more that does not start with it
    const start = text.lastIndexOf('\n', m.index) + 1
    const end = text.indexOf('\n', m.index)
    const line = text.slice(start, end < 0 ? undefined : end)
    const words = line.trim().split(/\s+/).length
    if (words < 6 || !text.slice(start, m.index).trim()) return m[0]
  }
  for (const line of text.split('\n')) {
    const mark = /\p{Ll}/u.test(line) ? LEFTOVER_MARK.exec(line) : null
    if (mark) return mark[0]
  }
  return undefined
}
