// SPDX-License-Identifier: Apache-2.0
/**
 * ARPAbet phones, their one-character codes in the lexicon file, and the regular
 * inflections (-s, -ed, -ing and a few more) applied to ARPAbet pronunciations, after
 * misaki's stem rules (Apache-2.0); shared by speech (packages/tts) and the robot singer. No
 * imports: speech's data build (tools/tts/en/build.mjs) imports this file by its path and drops
 * every lexicon entry that `derive` already gets right, so the runtime and the build always agree.
 */

const VOWELS = [
  'AA',
  'AE',
  'AH',
  'AO',
  'AW',
  'AY',
  'EH',
  'ER',
  'EY',
  'IH',
  'IY',
  'OW',
  'OY',
  'UH',
  'UW',
]
const CONSONANTS = [
  'B',
  'CH',
  'D',
  'DH',
  'F',
  'G',
  'HH',
  'JH',
  'K',
  'L',
  'M',
  'N',
  'NG',
  'P',
  'R',
  'S',
  'SH',
  'T',
  'TH',
  'V',
  'W',
  'Y',
  'Z',
  'ZH',
]

/** every phone with its stress digit for vowels, in code order */
const PHONES: readonly string[] = [
  ...CONSONANTS,
  ...VOWELS.flatMap((v) => [v + '0', v + '1', v + '2']),
]
/** code character of PHONES[i]: '0' + i (all printable ASCII, never a space) */
const CODE_BASE = 0x30
const PHONE_INDEX = new Map(PHONES.map((p, i) => [p, i]))

export const encodePhones = (phones: readonly string[]): string =>
  phones
    .map((p) => {
      const i = PHONE_INDEX.get(p)
      if (i === undefined) throw new Error(`unknown phone ${p}`)
      return String.fromCharCode(CODE_BASE + i)
    })
    .join('')

export const decodePhones = (code: string): string[] => {
  const out: string[] = []
  for (let i = 0; i < code.length; i++) out.push(PHONES[code.charCodeAt(i) - CODE_BASE] ?? '')
  return out
}

export const isVowel = (phone: string): boolean => /\d$/.test(phone)

/** a pronunciation lookup: phones, or undefined when the word is unknown */
type Lookup = (word: string) => string[] | undefined

const VOICELESS = new Set(['P', 'T', 'K', 'F', 'TH'])
const SIBILANTS = new Set(['S', 'Z', 'SH', 'ZH', 'CH', 'JH'])
const VOICELESS_ED = new Set(['P', 'K', 'F', 'TH', 'SH', 'S', 'CH'])

/** -s and -'s: /s/ after a voiceless stop or fricative, /ɪz/ after a sibilant, else /z/ */
export const addS = (stem: readonly string[]): string[] => {
  const last = stem[stem.length - 1] ?? ''
  if (VOICELESS.has(last)) return [...stem, 'S']
  if (SIBILANTS.has(last)) return [...stem, 'IH0', 'Z']
  return [...stem, 'Z']
}

/** -ed: /ɪd/ after t and d, /t/ after a voiceless sound, else /d/ */
export const addEd = (stem: readonly string[]): string[] => {
  const last = stem[stem.length - 1] ?? ''
  if (last === 'T' || last === 'D') return [...stem, 'IH0', 'D']
  if (VOICELESS_ED.has(last)) return [...stem, 'T']
  return [...stem, 'D']
}

const DOUBLED = /([bdgklmnprstvz])\1$/

/**
 * The stems a word may come from, with the suffix to add, in the order tried. Spelling
 * rules: cities ← city, making ← make, stopped ← stop, carried ← carry.
 */
const candidates = (w: string): [string, (s: readonly string[]) => string[]][] => {
  const out: [string, (s: readonly string[]) => string[]][] = []
  const add = (stem: string, fn: (s: readonly string[]) => string[]) => {
    if (stem.length >= 2) out.push([stem, fn])
  }
  if (w.endsWith("'s")) add(w.slice(0, -2), addS)
  else if (w.endsWith("s'")) add(w.slice(0, -2), addS)
  else if (w.endsWith('ies') && w.length > 4) add(w.slice(0, -3) + 'y', addS)
  else if (w.endsWith('es') && w.length > 4) {
    add(w.slice(0, -1), addS)
    add(w.slice(0, -2), addS)
  } else if (w.endsWith('s') && !w.endsWith('ss')) add(w.slice(0, -1), addS)
  if (w.endsWith('ied') && w.length > 4) add(w.slice(0, -3) + 'y', addEd)
  else if (w.endsWith('ed') && w.length > 4) {
    const stem = w.slice(0, -2)
    add(stem + 'e', addEd)
    add(stem, addEd)
    if (DOUBLED.test(stem)) add(stem.slice(0, -1), addEd)
  }
  if (w.endsWith('ing') && w.length > 4) {
    const stem = w.slice(0, -3)
    const ing = (s: readonly string[]) => [...s, 'IH0', 'NG']
    add(stem, ing)
    add(stem + 'e', ing)
    if (DOUBLED.test(stem) || stem.endsWith('ck')) add(stem.slice(0, -1), ing)
  }
  if (w.endsWith('ly') && w.length > 4) {
    const stem = w.slice(0, -2)
    const ly = (s: readonly string[]) => [...s, 'L', 'IY0']
    add(stem, ly)
    if (stem.endsWith('i'))
      add(stem.slice(0, -1) + 'y', (s) => [...s.slice(0, -1), 'AH0', 'L', 'IY0'])
  }
  if (w.endsWith('ness') && w.length > 6) add(w.slice(0, -4), (s) => [...s, 'N', 'AH0', 'S'])
  if (w.endsWith('ers') && w.length > 5) add(w.slice(0, -3), (s) => [...s, 'ER0', 'Z'])
  else if (w.endsWith('er') && w.length > 4) add(w.slice(0, -2), (s) => [...s, 'ER0'])
  return out
}

/**
 * A regular inflection of a known stem, or undefined. `lookup` finds the stem (and may
 * itself derive it); the first candidate whose stem is known wins.
 */
export const derive = (word: string, lookup: Lookup): string[] | undefined => {
  for (const [stem, fn] of candidates(word)) {
    const phones = lookup(stem)
    if (phones) return fn(phones)
  }
  return undefined
}

/**
 * Two pronunciations that read the same after the conversion to misaki's symbols: an
 * unstressed AH0 or IH0 before a final D or Z both become ᵻ there.
 */
export const samePhones = (a: readonly string[], b: readonly string[]): boolean => {
  if (a.length !== b.length) return false
  const n = a.length
  return a.every((p, i) => {
    if (p === b[i]) return true
    const reduced = (x: string) => x === 'AH0' || x === 'IH0'
    return (
      i === n - 2 && reduced(p) && reduced(b[i] ?? '') && (a[n - 1] === 'D' || a[n - 1] === 'Z')
    )
  })
}
