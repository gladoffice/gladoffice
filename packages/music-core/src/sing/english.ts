// SPDX-License-Identifier: Apache-2.0
/**
 * English words for the robot singer (docs/spec/music/singer.md): a word is looked up whole, as
 * its spelling says little about a syllable alone, and its sounds are shared out over the
 * syllables the score writes.
 */
import { decodePhones, derive, isVowel } from './arpabet'
import { letterToSound } from './letter-to-sound'
import { phonesOf, syllableOf, type Syllable } from './phones'

export type Lexicon = ReadonlyMap<string, string>

/** ARPAbet sounds the singer makes of two */
const PAIRS: Record<string, string> = {
  AY: 'A ~IH',
  EY: 'E ~IY',
  OW: 'O ~UH',
  AW: 'A ~UH',
  OY: 'AO ~IH',
  CH: 'T SH',
  JH: 'D ZH',
  AH0: 'AX',
}
/** consonants a syllable may start with, besides a single one */
const ONSETS = new Set(
  (
    'P L,P R,B L,B R,T R,T W,D R,D W,K L,K R,K W,G L,G R,F L,F R,TH R,SH R,S P,S T,S K,S M,S N,' +
    'S L,S W,S P L,S P R,S T R,S K R,S K W,P Y,B Y,K Y,M Y,F Y,HH Y,V Y'
  ).split(','),
)

const lookup = (word: string, lexicon: Lexicon, depth = 0): string[] | undefined => {
  const codes = lexicon.get(word)
  if (codes !== undefined) return decodePhones(codes)
  return depth > 2 ? undefined : derive(word, (stem) => lookup(stem, lexicon, depth + 1))
}
/** an apostrophe the dictionary does not list the word with (ev'ry, singin') is left out */
const known = (word: string, lexicon: Lexicon) =>
  lookup(word, lexicon) ?? lookup(word.replaceAll("'", ''), lexicon)

function syllable(phones: string[]): Syllable | undefined {
  const vowels = phones.filter(isVowel)
  const stressed = vowels.findIndex((p) => !p.endsWith('0'))
  return syllableOf(
    phones.flatMap((p) =>
      phonesOf(PAIRS[p] ?? PAIRS[p.replace(/\d$/, '')] ?? p.replace(/\d$/, '')),
    ),
    Math.max(0, stressed),
  )
}

/** Cuts a word's phones into `vowels.length` syllables with so many vowels each. */
function cut(phones: string[], vowels: number[]): string[][] {
  const at = phones.flatMap((p, i) => (isVowel(p) ? [i] : []))
  const out: string[][] = []
  let from = 0
  let seen = 0
  for (const count of vowels.slice(0, -1)) {
    seen += count
    const next = at[seen]!
    // the longest run of consonants before the next vowel that can start a syllable
    let start = next
    const after = at[seen - 1]! + 1
    if (start > after && phones[start - 1] !== 'NG') start--
    while (start > after && ONSETS.has(phones.slice(start - 1, next).join(' '))) start--
    out.push(phones.slice(from, start))
    from = start
  }
  return [...out, phones.slice(from)]
}

/** The syllables of one word written as `parts`, one part a note. */
function word(parts: string[], lexicon: Lexicon): (Syllable | undefined)[] {
  const phones = known(parts.join(''), lexicon) ?? letterToSound(parts.join(''))
  if (parts.length === 1) return [syllable(phones)]
  const total = phones.filter(isVowel).length
  if (total < parts.length)
    return parts.map((part) => syllable(known(part, lexicon) ?? letterToSound(part)))
  // each part takes as many vowels as it spells (ev-ery: 1 and 2), the last one what is left
  const vowels = parts.map((part) => Math.max(1, part.match(/[aeiouy]+/g)?.length ?? 1))
  let left = total
  vowels.forEach((count, i) => {
    const last = i === vowels.length - 1
    vowels[i] = last ? left : Math.min(count, left - (vowels.length - 1 - i))
    left -= vowels[i]!
  })
  return cut(phones, vowels).map(syllable)
}

const letters = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[’‘]/g, "'")
    .toLowerCase()
    .replace(/[^a-z' ]+/g, (gap) => (/[\s\u203F-]/.test(gap) ? ' ' : ''))
    .trim()

/** The syllables of a word's notes; a single note may carry several words ("in the"). */
export function englishSyllables(texts: string[], lexicon: Lexicon): (Syllable | undefined)[] {
  const parts = texts.map(letters)
  if (parts.length > 1)
    return word(
      parts.map((p) => p.replaceAll(' ', '')),
      lexicon,
    )
  const phones = parts[0]!
    .split(' ')
    .filter((w) => /[a-z]/.test(w))
    .flatMap((w) => known(w, lexicon) ?? letterToSound(w))
  return [syllable(phones)]
}
