// SPDX-License-Identifier: Apache-2.0
/**
 * The English text as pieces with their spans in the input: words, numbers (with their
 * currency sign, ordinal or plural ending and the unit after them), times, symbols and
 * punctuation. Each piece says what is read for it; enG2P (index.ts) turns that into
 * phonemes. Our own normalisation, matching what misaki reads where misaki reads it.
 */
import { cardinal, decimal, ordinal, year } from './numbers'
import { ABBREVIATIONS, CURRENCIES, SYMBOLS, UNITS } from './words'

export type Piece =
  /** a written word, read with its context */
  | { kind: 'word'; text: string; start: number; end: number; word: string }
  /** words read for a number, symbol or abbreviation; `s` adds the plural ending */
  | {
      kind: 'say'
      text: string
      start: number
      end: number
      words: string[]
      s?: boolean
      spell?: string
    }
  /** a punctuation mark, read as itself ('' when silent) */
  | { kind: 'punct'; text: string; start: number; end: number; mark: string }

const PATTERN = new RegExp(
  [
    String.raw`(?<space>\s+)`,
    String.raw`(?<time>\d{1,2}:\d{2})(?!\d)`,
    String.raw`(?<money>[$£€¥]\d+(?:,\d{3})*(?:\.\d+)?)`,
    String.raw`(?<num>-?\d+(?:,\d{3})*(?:\.\d+)?(?:st|nd|rd|th|s|'s)?|\.\d+)`,
    String.raw`(?<dotted>(?:[A-Za-z]\.){2,})`,
    String.raw`(?<degree>°[CF]?)`,
    String.raw`(?<word>[\p{L}]+(?:['’][\p{L}]+)*(?:-[\p{L}]+(?:['’][\p{L}]+)*)*'?\.?)`,
    String.raw`(?<dots>\.{2,}|…)`,
    String.raw`(?<dash>\s?[-–]\s|—)`,
    String.raw`(?<other>.)`,
  ].join('|'),
  'gsu',
)

const PUNCTS = new Set(';:,.!?—…"“”()')
const SCALE = new Set(['thousand', 'million', 'billion', 'trillion'])

/** misaki reads a four-digit number without a comma as a year, any other as a cardinal */
function numberWords(raw: string): { words: string[]; s: boolean } {
  let s = false
  let body = raw
  const suffix = /(st|nd|rd|th|'s|s)$/.exec(body)?.[1]
  if (suffix) body = body.slice(0, -suffix.length)
  const minus = body.startsWith('-')
  if (minus) body = body.slice(1)
  let text: string
  if (suffix && suffix !== 's' && suffix !== "'s") text = ordinal(BigInt(body.replaceAll(',', '')))
  else if (!minus && /^\d{4}$/.test(body)) text = year(Number(body))
  else if (body.includes('.')) text = decimal(body.replaceAll(',', ''))
  else text = cardinal(BigInt(body.replaceAll(',', '')))
  if (suffix === 's' || suffix === "'s") s = true
  return { words: [...(minus ? ['minus'] : []), ...text.split(' ')], s }
}

/** "$12.50" → twelve dollars and fifty cents; "$3" → three dollars */
function moneyWords(sign: string, amount: string): string[] {
  const [unit, units, cent, cents] = CURRENCIES[sign] ?? ['', '', '', '']
  const [int = '0', frac = ''] = amount.replaceAll(',', '').split('.')
  if (frac.length > 2) return [...decimal(`${int}.${frac}`).split(' '), units]
  const whole = BigInt(int || '0')
  const small = frac ? Number(frac.padEnd(2, '0')) : 0
  const out: string[] = []
  if (whole > 0n || !small) out.push(...cardinal(whole).split(' '), whole === 1n ? unit : units)
  if (small) {
    if (out.length) out.push('and')
    out.push(...cardinal(small).split(' '), small === 1 ? cent : cents)
  }
  return out
}

function timeWords(t: string): string[] {
  const [h = '0', m = '0'] = t.split(':')
  const hour = cardinal(Number(h)).split(' ')
  const min = Number(m)
  if (min === 0) return [...hour, "o'clock"]
  return [...hour, ...(min < 10 ? ['oh', ...cardinal(min).split(' ')] : cardinal(min).split(' '))]
}

/** the input as pieces, every character in exactly one piece's span or in a space */
export function pieces(text: string): Piece[] {
  const out: Piece[] = []
  let currency: string | undefined
  for (const m of text.matchAll(PATTERN)) {
    const g = m.groups ?? {}
    const start = m.index ?? 0
    let raw = m[0]
    const end = () => start + raw.length
    if (g.space !== undefined) continue
    if (g.time) out.push({ kind: 'say', text: raw, start, end: end(), words: timeWords(raw) })
    else if (g.money) {
      const sign = raw[0] ?? '$'
      const amount = raw.slice(1)
      const after = /^\s+([a-z]+)/.exec(text.slice(end()))?.[1]
      if (after && SCALE.has(after)) {
        currency = sign
        out.push({
          kind: 'say',
          text: raw,
          start,
          end: end(),
          words: numberWords(amount.replaceAll(',', '')).words,
        })
      } else
        out.push({ kind: 'say', text: raw, start, end: end(), words: moneyWords(sign, amount) })
    } else if (g.num) {
      // a minus sign only at the start of a word; elsewhere the hyphen is a dash
      if (raw.startsWith('-') && start > 0 && !/\s/.test(text[start - 1] ?? '')) {
        out.push({ kind: 'punct', text: '-', start, end: start + 1, mark: '' })
        raw = raw.slice(1)
        const s = start + 1
        const { words, s: plural } = numberWords(raw)
        out.push({ kind: 'say', text: raw, start: s, end: s + raw.length, words, s: plural })
        continue
      }
      const { words, s } = raw.startsWith('.')
        ? {
            words: decimal('0' + raw)
              .split(' ')
              .slice(1),
            s: false,
          }
        : numberWords(raw)
      out.push({ kind: 'say', text: raw, start, end: end(), words, s })
    } else if (g.dotted) {
      const lower = raw.toLowerCase()
      const abbr = ABBREVIATIONS[lower]
      if (abbr) out.push({ kind: 'say', text: raw, start, end: end(), words: abbr.split(' ') })
      else
        out.push({
          kind: 'say',
          text: raw,
          start,
          end: end(),
          words: [],
          spell: lower.replaceAll('.', ''),
        })
    } else if (g.word) {
      let word = raw
      if (word.endsWith('.')) {
        // St. is Saint before a name and Street after one
        const saint = word === 'St.' && /^\s+[A-Z]/.test(text.slice(end()))
        const abbr = saint ? 'saint' : ABBREVIATIONS[word.toLowerCase()]
        if (abbr) {
          out.push({ kind: 'say', text: word, start, end: end(), words: abbr.split(' ') })
          continue
        }
        word = word.slice(0, -1)
        raw = word
      }
      const lower = word.toLowerCase()
      const prev = out[out.length - 1]
      const unit = UNITS[lower]
      if (
        unit &&
        prev?.kind === 'say' &&
        /\d$/.test(prev.text) &&
        !prev.spell &&
        (word === lower || word.length > 1)
      ) {
        const one = prev.words.length === 1 && prev.words[0] === 'one'
        out.push({
          kind: 'say',
          text: word,
          start,
          end: end(),
          words: (one ? unit[0] : unit[1]).split(' '),
        })
      } else if (
        (lower === 'am' || lower === 'pm') &&
        prev?.kind === 'say' &&
        /\d$/.test(prev.text)
      ) {
        out.push({ kind: 'say', text: word, start, end: end(), words: [], spell: lower })
      } else if (currency && SCALE.has(lower)) {
        const units = CURRENCIES[currency]?.[1] ?? ''
        currency = undefined
        out.push({ kind: 'say', text: word, start, end: end(), words: [lower, units] })
      } else out.push({ kind: 'word', text: word, start, end: end(), word })
      if (raw !== m[0])
        out.push({ kind: 'punct', text: '.', start: end(), end: end() + 1, mark: '.' })
    } else if (g.degree) {
      const unit = UNITS[raw.toLowerCase()]
      out.push({ kind: 'say', text: raw, start, end: end(), words: (unit?.[1] ?? '').split(' ') })
    } else if (g.dots) out.push({ kind: 'punct', text: raw, start, end: end(), mark: '…' })
    else if (g.dash) {
      const s = start + raw.search(/[-–—]/)
      out.push({ kind: 'punct', text: text[s] ?? '-', start: s, end: s + 1, mark: '—' })
    } else {
      const sym = SYMBOLS[raw]
      if (sym) out.push({ kind: 'say', text: raw, start, end: end(), words: [sym] })
      else {
        let mark = PUNCTS.has(raw) ? raw : ''
        if (raw === '"') mark = start === 0 || /\s|[(]/.test(text[start - 1] ?? '') ? '“' : '”'
        out.push({ kind: 'punct', text: raw, start, end: end(), mark })
      }
    }
  }
  return out
}
