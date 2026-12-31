// SPDX-License-Identifier: Apache-2.0
/**
 * ARPAbet (CMUdict) to misaki's American phoneme symbols, the set Kokoro was trained on:
 * the diphthongs as one letter (A I O W Y), ɜɹ and əɹ for r-coloured vowels, the stress
 * mark right before its vowel, the flapped t written T, the reduced ᵊ before a syllabic n,
 * l or m and ᵻ in the -ed and -es endings. Our own mapping, written after misaki's
 * conventions (Apache-2.0).
 */
import { isVowel } from '@gladoffice/music-core/arpabet'

const VOWEL: Record<string, [string, string]> = {
  // [stressed, unstressed]
  AA: ['ɑ', 'ɑ'],
  AE: ['æ', 'æ'],
  AH: ['ʌ', 'ə'],
  AO: ['ɔ', 'ɔ'],
  AW: ['W', 'W'],
  AY: ['I', 'I'],
  EH: ['ɛ', 'ɛ'],
  ER: ['ɜɹ', 'əɹ'],
  EY: ['A', 'A'],
  IH: ['ɪ', 'ɪ'],
  IY: ['i', 'i'],
  OW: ['O', 'O'],
  OY: ['Y', 'Y'],
  UH: ['ʊ', 'ʊ'],
  UW: ['u', 'u'],
}

const CONSONANT: Record<string, string> = {
  B: 'b',
  CH: 'ʧ',
  D: 'd',
  DH: 'ð',
  F: 'f',
  G: 'ɡ',
  HH: 'h',
  JH: 'ʤ',
  K: 'k',
  L: 'l',
  M: 'm',
  N: 'n',
  NG: 'ŋ',
  P: 'p',
  R: 'ɹ',
  S: 's',
  SH: 'ʃ',
  T: 't',
  TH: 'θ',
  V: 'v',
  W: 'w',
  Y: 'j',
  Z: 'z',
  ZH: 'ʒ',
}

const SIBILANT = new Set(['S', 'Z', 'SH', 'ZH', 'CH', 'JH'])
const SYLLABIC = new Set(['N', 'L'])
/** consonants after which an unstressed AH before n, l or m stays ə (station, seven) */
const FULL_SCHWA = new Set(['SH', 'ZH', 'V', 'DH', 'R', 'W', 'HH', 'M', 'N'])

const stressOf = (p: string): number => Number(p[p.length - 1])
const base = (p: string): string => (isVowel(p) ? p.slice(0, -1) : p)

/**
 * CMUdict's stress as misaki has it: of several primary stresses only the last stays
 * primary (nineteen, outside), and a final secondary -y is unstressed (company).
 */
function restress(phones: readonly string[]): string[] {
  const primaries = phones.flatMap((p, i) => (isVowel(p) && stressOf(p) === 1 ? [i] : []))
  const last = primaries[primaries.length - 1]
  return phones.map((p, i) => {
    if (!isVowel(p)) return p
    if (stressOf(p) === 1 && i !== last) return base(p) + '2'
    if (p === 'IY2' && i === phones.length - 1) return 'IY0'
    return p
  })
}

/** one word's phones in misaki's symbols */
export function toMisaki(input: readonly string[]): string {
  const phones = restress(input)
  let out = ''
  const n = phones.length
  for (let i = 0; i < n; i++) {
    const p = phones[i] ?? ''
    const prev = phones[i - 1]
    const next = phones[i + 1]
    if (!isVowel(p)) {
      if (
        p === 'T' &&
        prev &&
        next &&
        i > 0 &&
        (isVowel(prev) || prev === 'R') &&
        isVowel(next) &&
        stressOf(next) === 0
      ) {
        // a t between a vowel (or r) and an unstressed vowel is flapped; before a syllabic
        // n it is a glottal stop, which misaki writes t and drops the schwa (kitten)
        const after = phones[i + 2]
        if (
          isVowel(prev) &&
          base(next) === 'AH' &&
          after === 'N' &&
          (i + 3 === n || !isVowel(phones[i + 3] ?? ''))
        ) {
          out += 'tn'
          i += 2
          continue
        }
        out += 'T'
        continue
      }
      out += CONSONANT[p] ?? ''
      continue
    }
    const b = base(p)
    const stress = stressOf(p)
    const pair = VOWEL[b] ?? ['', '']
    let v = stress > 0 ? pair[0] : pair[1]
    // the vowel before r is lax in misaki's set (here, query)
    if (b === 'IY' && next === 'R') v = 'ɪ'
    if (stress === 0) {
      const last = i === n - 2
      if ((b === 'AH' || b === 'IH') && last && next === 'D' && (prev === 'T' || prev === 'D'))
        v = 'ᵻ'
      else if ((b === 'AH' || b === 'IH') && last && next === 'Z' && prev && SIBILANT.has(prev))
        v = 'ᵻ'
      else if (
        b === 'AH' &&
        next &&
        SYLLABIC.has(next) &&
        prev &&
        !isVowel(prev) &&
        phones.slice(0, i).some((x) => isVowel(x) && stressOf(x) > 0) &&
        !FULL_SCHWA.has(prev) &&
        (i + 2 === n || !isVowel(phones[i + 2] ?? ''))
      )
        v = 'ᵊ'
      else if (b === 'IH' && i > 0 && next !== 'NG' && !(next === 'K' && i + 2 === n)) v = 'ə'
    }
    out += (stress === 1 ? 'ˈ' : stress === 2 ? 'ˌ' : '') + v
  }
  return out
}
