// SPDX-License-Identifier: Apache-2.0
/**
 * One written word to misaki's phonemes: the context-dependent function words (the, a, to,
 * in), heteronyms, function-word weak forms, spelled acronyms, the CMUdict lexicon and its
 * regular inflections, then compounds (GladOffice → Glad + Office, one-way) and known
 * prefixes, and at last the letter-to-sound rules. After misaki's lexicon (Apache-2.0).
 */
import { decodePhones, derive } from '@gladoffice/music-core/arpabet'
import { letterToSound } from '@gladoffice/music-core/letter-to-sound'
import { toMisaki } from './arpabet'
import { applyStress, joinParts, spelled } from './stress'
import { EXTRA_WORDS, FUNCTION_WORDS, HETERONYMS, LETTERS, READ_ACRONYMS } from './words'

/** the English G2P data: the lexicon, word → phone codes (music-core's arpabet.ts) */
export interface EnData {
  readonly lexicon: ReadonlyMap<string, string>
}

/** the words around a word: lowercase text, and whether the next word starts with a vowel
 * (null at the end or before a pause) */
export interface WordContext {
  prev: string
  next: string
  nextVowel: boolean | null
}

/** CMUdict phones of a lowercase word, or of its regular inflection */
function lexiconPhones(word: string, data: EnData, depth = 0): string[] | undefined {
  const code = data.lexicon.get(word)
  if (code !== undefined) return decodePhones(code)
  if (depth > 2) return undefined
  return derive(word, (stem) => lexiconPhones(stem, data, depth + 1))
}

const PREFIXES = [
  'un',
  're',
  'pre',
  'dis',
  'mis',
  'non',
  'co',
  'anti',
  'over',
  'under',
  'out',
  'super',
  'sub',
  'inter',
  'micro',
  'cyber',
  'multi',
  'self',
]

/** a split into two or three lexicon words (sand|castle, glad|office); undefined if none */
function compound(w: string, data: EnData, parts = 2): string[] | undefined {
  for (let i = w.length - 3; i >= 3; i--) {
    const head = w.slice(0, i)
    const tail = w.slice(i)
    if (!data.lexicon.has(head)) continue
    if (lexiconPhones(tail, data)) return [head, tail]
    if (parts > 2) {
      const rest = compound(tail, data, 2)
      if (rest) return [head, ...rest]
    }
  }
  for (const p of PREFIXES) {
    if (w.length > p.length + 2 && w.startsWith(p) && lexiconPhones(w.slice(p.length), data))
      return [p, w.slice(p.length)]
  }
  return undefined
}

const PREFIX_PHONEMES: Record<string, string> = {
  un: 'ˌʌn',
  re: 'ɹi',
  pre: 'pɹi',
  dis: 'dɪs',
  mis: 'mɪs',
  non: 'nˌɑn',
  co: 'kˌO',
}

/** British spellings CMUdict lacks, in American spelling: colour, metre, organise */
const american = (w: string): string =>
  w
    .replace(/our(s|ful|ed|ing|ite|ites|able)?$/, 'or$1')
    .replace(/our(?=[a-z])/, 'or')
    .replace(/([^aeiou])re(s?)$/, '$1er$2')
    .replace(/is(e|es|ed|ing|ation|ations|able|er|ers)$/, 'iz$1')
    .replace(/yse(s|d)?$/, 'yze$1')
    .replace(/ll(ed|ing|er|ers)$/, 'l$1')
    .replace(/ogue$/, 'og')

/** the prefix un- keeps its vowel and a secondary stress (unexpected → ˌʌn) */
const unPrefix = (w: string, phones: string[]): string[] =>
  w.startsWith('un') && phones[0] === 'AH0' && phones[1] === 'N' && phones.length > 3
    ? ['AH2', ...phones.slice(1)]
    : phones

/** -day keeps its diphthong with a secondary stress (Tuesday → tˈuzdˌA) */
const daySuffix = (w: string, phones: string[]): string[] => {
  const n = w.endsWith('days') ? phones.length - 1 : phones.length
  return /days?$/.test(w) && phones[n - 2] === 'D' && phones[n - 1] === 'IY0'
    ? [...phones.slice(0, n - 1), 'EY2', ...phones.slice(n)]
    : phones
}

/** a lowercase word without context: lexicon, compound or prefix, letter-to-sound */
function plainWord(w: string, data: EnData): string {
  const extra = EXTRA_WORDS[w]
  if (extra) return extra
  const phones = lexiconPhones(w, data) ?? lexiconPhones(american(w), data)
  if (phones) return toMisaki(daySuffix(w, unPrefix(w, phones)))
  const parts = compound(w, data, 3)
  if (parts)
    return joinParts(
      parts.map((p) => PREFIX_PHONEMES[p] ?? toMisaki(lexiconPhones(p, data) ?? letterToSound(p))),
    )
  return toMisaki(letterToSound(w))
}

const isUpper = (s: string): boolean => s === s.toUpperCase() && s !== s.toLowerCase()

/** an all-capital word: read as a word (NASA) or spelled (FBI); plural PDFs too */
function acronym(word: string, data: EnData): string | undefined {
  const plural = /^[A-Z]{2,}s$/.test(word)
  const letters = plural ? word.slice(0, -1) : word
  if (!/^[A-Z]{2,}$/.test(letters)) return undefined
  const lower = letters.toLowerCase()
  let ps: string | undefined
  if (READ_ACRONYMS.has(lower) || (letters.length > 3 && /[AEIOU]/.test(letters))) {
    const extra = EXTRA_WORDS[lower]
    if (extra) return applyStress(extra, 2) + (plural ? 'z' : '')
    const phones = data.lexicon.has(lower) ? lexiconPhones(lower, data) : undefined
    if (phones && phones.filter((p) => p.endsWith('1')).length === 1)
      ps = applyStress(toMisaki(phones), 2)
  }
  ps ??= spelled([...lower].map((c) => LETTERS[c] ?? ''))
  return plural ? ps + 'z' : ps
}

/** "the", "a", "to", "in" and friends, whose reading depends on the next word */
function contextual(word: string, ctx: WordContext): string | undefined {
  switch (word) {
    case 'the':
    case 'The':
      return ctx.nextVowel ? 'ði' : 'ðə'
    case 'a':
      return 'ɐ'
    case 'A':
      return ctx.nextVowel === null ? 'ˈA' : 'ɐ'
    case 'an':
    case 'An':
      return 'ɐn'
    case 'to':
    case 'To':
      return ctx.nextVowel === null ? 'tˈu' : ctx.nextVowel ? 'tʊ' : 'tə'
    case 'in':
    case 'In': {
      const particle =
        ctx.nextVowel === null ||
        [
          'from',
          'to',
          'with',
          'on',
          'at',
          'for',
          'and',
          'or',
          'here',
          'there',
          'again',
          'now',
          'too',
        ].includes(ctx.next)
      return particle ? 'ˈɪn' : 'ɪn'
    }
    case 'I':
      return 'ˌI'
    case 'am':
      return ctx.nextVowel === null ? 'ˈæm' : 'ɐm'
    case 'used':
    case 'Used':
      return ctx.next === 'to' ? 'jˈust' : 'jˈuzd'
    case 'This':
      return 'ðˌɪs'
    case 'That':
      return 'ðˌæt'
    case 'that':
      return ctx.nextVowel === null ||
        !(ctx.next in FUNCTION_WORDS || ctx.next === 'i' || ctx.next === 'the')
        ? 'ðˈæt'
        : 'ðæt'
    case 'this':
      return ctx.nextVowel === null ? 'ðˈɪs' : 'ðɪs'
  }
  return undefined
}

/** misaki's stress for a capitalised (0.5) or all-capital (2) word */
const capStress = (word: string): number | undefined =>
  word === word.toLowerCase() ? undefined : isUpper(word) && word.length > 1 ? 2 : 0.5

/** one written word (letters, apostrophes, hyphens) in its context */
export function wordPhonemes(word: string, data: EnData, ctx: WordContext): string {
  const special = contextual(word, ctx)
  if (special !== undefined) return special
  // accents only change the spelling here (Beyoncé, café)
  const w = word.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('’', "'")
  const het = HETERONYMS[w]
  if (het) return het[2](ctx.prev, ctx.next) ? het[1] : het[0]
  if (word.length > 1 && isUpper(word.replace(/s$/, ''))) {
    const ps = acronym(word, data)
    if (ps) return ps
  }
  const fn = FUNCTION_WORDS[w]
  if (fn !== undefined) return applyStress(fn, capStress(word))
  // hyphenated words and camelCase brands: each part, joined
  const hyphened = w.split('-').filter(Boolean)
  if (hyphened.length > 1) {
    const ps = hyphened.map((p, i) => {
      const next = hyphened[i + 1]
      if (p === 'the') return next && /^[aeiou]/.test(next) ? 'ði' : 'ðə'
      return FUNCTION_WORDS[p] ?? (p.length === 1 ? (LETTERS[p] ?? '') : plainWord(p, data))
    })
    return joinParts(ps, (hyphened[0] ?? '').length === 1)
  }
  const camel = word.match(/[A-Z]?[a-z]+|[A-Z]+(?![a-z])/g)
  if (camel && camel.length > 1 && camel.join('') === word) {
    return joinParts(
      camel.map((p) =>
        isUpper(p) && p.length > 1 ? (acronym(p, data) ?? '') : plainWord(p.toLowerCase(), data),
      ),
    )
  }
  const known = lexiconPhones(w, data) ? w : w.replace(/'/g, '')
  return applyStress(plainWord(known, data), capStress(word))
}
