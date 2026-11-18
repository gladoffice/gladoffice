// SPDX-License-Identifier: Apache-2.0
/**
 * Letter-to-sound rules for words no lexicon entry, inflection or compound split covers
 * (names, brands, invented words). Our own small rule set: longest spelling first, with the
 * few contexts English spelling needs (a silent final e lengthens the vowel before it, c
 * and g soften before e, i and y), then a default stress: the first syllable, or the one
 * before -tion, -sion, -ic, -ity and similar endings. Output is ARPAbet like CMUdict.
 */
import { isVowel } from './inflect'

const V = 'aeiouy'
const isV = (c: string | undefined): boolean => !!c && V.includes(c)

/** [spelling, phones]; tried longest first at each position */
const RULES: [string, string][] = [
  ['tion', 'SH AH0 N'],
  ['sion', 'ZH AH0 N'],
  ['ough', 'AO1'],
  ['augh', 'AO1'],
  ['eigh', 'EY1'],
  ['tch', 'CH'],
  ['dge', 'JH'],
  ['igh', 'AY1'],
  ['sch', 'SH'],
  ['ture', 'CH ER0'],
  ['ous', 'AH0 S'],
  ['ph', 'F'],
  ['sh', 'SH'],
  ['ch', 'CH'],
  ['th', 'TH'],
  ['wh', 'W'],
  ['ck', 'K'],
  ['ng', 'NG'],
  ['qu', 'K W'],
  ['kn', 'N'],
  ['wr', 'R'],
  ['gh', 'G'],
  ['ee', 'IY1'],
  ['ea', 'IY1'],
  ['oo', 'UW1'],
  ['ai', 'EY1'],
  ['ay', 'EY1'],
  ['oa', 'OW1'],
  ['oi', 'OY1'],
  ['oy', 'OY1'],
  ['ou', 'AW1'],
  ['ow', 'OW1'],
  ['au', 'AO1'],
  ['aw', 'AO1'],
  ['ew', 'UW1'],
  ['ie', 'IY1'],
  ['ei', 'EY1'],
  ['ue', 'UW1'],
  ['ar', 'AA1 R'],
  ['or', 'AO1 R'],
  ['er', 'ER1'],
  ['ir', 'ER1'],
  ['ur', 'ER1'],
  ['x', 'K S'],
  ['j', 'JH'],
  ['b', 'B'],
  ['d', 'D'],
  ['f', 'F'],
  ['h', 'HH'],
  ['k', 'K'],
  ['l', 'L'],
  ['m', 'M'],
  ['n', 'N'],
  ['p', 'P'],
  ['q', 'K'],
  ['r', 'R'],
  ['s', 'S'],
  ['t', 'T'],
  ['v', 'V'],
  ['w', 'W'],
  ['z', 'Z'],
]

const SHORT: Record<string, string> = { a: 'AE1', e: 'EH1', i: 'IH1', o: 'AA1', u: 'AH1', y: 'IH1' }
const LONG: Record<string, string> = { a: 'EY1', e: 'IY1', i: 'AY1', o: 'OW1', u: 'UW1', y: 'AY1' }

/** stress falls on the syllable before these endings (photographic, curiosity, nation) */
const PENULT = ['tion', 'sion', 'ic', 'ical', 'ity', 'ian', 'ial', 'ious', 'ia']

/** the phones of a lowercase word, ARPAbet with one primary stress */
export function letterToSound(word: string): string[] {
  const w = word.toLowerCase().replace(/[^a-z]/g, '')
  const out: string[] = []
  let i = 0
  while (i < w.length) {
    const c = w[i] ?? ''
    const rest = w.slice(i)
    // a silent final e, and the e of a final -es or -ed after a consonant
    if (c === 'e' && i === w.length - 1 && i > 1) break
    if (c === 'c' || c === 'g') {
      const soft = 'eiy'.includes(w[i + 1] ?? '-')
      if (c === 'c' && w[i + 1] === 'c') {
        out.push('K')
        i++
        continue
      }
      if (c === 'c' && w[i + 1] !== 'h') {
        out.push(soft ? 'S' : 'K')
        i++
        continue
      }
      if (c === 'g' && w[i + 1] !== 'h' && w[i + 1] !== 'g') {
        out.push(soft && i > 0 ? 'JH' : 'G')
        i++
        continue
      }
    }
    if (isV(c) && !(c === 'y' && i === 0)) {
      const rule = RULES.find(([s]) => s.length > 1 && isV(s[0]) && rest.startsWith(s))
      if (rule) {
        out.push(...rule[1].split(' '))
        i += rule[0].length
        continue
      }
      // a vowel before one consonant and a final e (or another vowel) is long: name, unit
      const next = w[i + 1]
      const after = w[i + 2]
      const magicE = next && !isV(next) && after === 'e' && i + 3 === w.length
      const open = next && !isV(next) && isV(after) && after !== 'e' && c !== 'e' && i === 0
      const final = i === w.length - 1
      if (c === 'y' && final) out.push('IY0')
      else if (final && c === 'o') out.push('OW1')
      else if (final && c === 'a') out.push('AH0')
      else if (final && c === 'i') out.push('IY1')
      else out.push((magicE || open || final ? LONG : SHORT)[c] ?? 'AH1')
      i++
      continue
    }
    if (c === 'y') {
      out.push('Y')
      i++
      continue
    }
    const rule = RULES.find(([s]) => rest.startsWith(s))
    if (rule) {
      out.push(...rule[1].split(' '))
      i += rule[0].length
      // a doubled consonant is one sound
      if (w[i] === c && rule[0].length === 1) i++
      continue
    }
    i++
  }
  return restress(out, w)
}

/** one primary stress: on the syllable before a PENULT ending, else the first */
function restress(phones: string[], w: string): string[] {
  const vowels = phones.flatMap((p, i) => (isVowel(p) ? [i] : []))
  if (!vowels.length) return phones
  let target = vowels[0] ?? 0
  const ending = PENULT.find((e) => w.endsWith(e))
  if (ending && vowels.length > 1) {
    // count the ending's vowels from the end
    const endVowels =
      ending === 'tion' || ending === 'sion' ? 1 : ending.replace(/[^aeiouy]/g, '').length
    target = vowels[Math.max(0, vowels.length - 1 - endVowels)] ?? target
  }
  return phones.map((p, i) => {
    if (!isVowel(p)) return p
    const b = p.slice(0, -1)
    if (i === target) return b + '1'
    // unstressed short vowels reduce to a schwa
    return (
      (b === 'AE' || b === 'AH' || b === 'EH' || b === 'AA' ? 'AH' : b === 'ER' ? 'ER' : b) + '0'
    )
  })
}
