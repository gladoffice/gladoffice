// SPDX-License-Identifier: Apache-2.0
/**
 * Phoneme words to timed sounds and pitch (docs/spec/tts.md, 12). The lengths follow Klatt's
 * published duration rules (1979): a shortest length, and a share of the rest by stress, place
 * and neighbours. Each syllable has its pitch targets: a stress on a falling line in English,
 * the tone in Mandarin.
 */
import type { PhonemeWord } from '../g2p/types'
import { SAMPLE_RATE } from '../timing'
import type { WordTokens } from '../tokenize'
import * as sounds from './sounds'
import { render, type Sound, type Target } from './voice'

const CONSONANTS: Record<string, sounds.Consonant> = sounds.CONSONANTS
const { EN_CONSONANTS, EN_VOWELS, ZH_FINALS, ZH_INITIALS } = sounds

type Part = Omit<Sound, 'from' | 'to'> & { length: number }
interface Syllable {
  /** its first sound and its vowel, as indexes */
  first: number
  vowel: number
  stress: number
  /** Mandarin: 1 to 5 */
  tone?: number
  /** the mark after it, '' within a clause */
  end: string
}

/**
 * seconds of quiet for a mark; the others (quotes, brackets) make none. A chunk's last mark counts
 * for no more than the 0.15 s that `level` keeps at its end.
 */
const PAUSE: Record<string, number> = {
  ',': 0.18,
  ';': 0.28,
  ':': 0.28,
  '—': 0.28,
  '.': 0.4,
  '!': 0.4,
  '?': 0.3,
  '…': 0.4,
}
/** lengths against Klatt's, whose readers spoke slowly */
const EN_PACE = 0.92
/** a consonant's or a mark's letter for one we have a sound for */
const SAME: Record<string, string> = { ɾ: 'T', ɒ: 'ɑ', a: 'ɑ', g: 'ɡ', r: 'ɹ', e: 'ɛ', o: 'O' }

const quiet = (length: number): Part => ({
  consonant: CONSONANTS._,
  length,
  loud: 0,
  ease: 1.5,
})

/** one English word: `next` is the first sound of the word after it, '' before a pause */
function english(word: string, end: string, next: string, parts: Part[], syllables: Syllable[]) {
  let stress = 0
  const all: { s: string; stress: number }[] = []
  for (const letter of word) {
    const s = SAME[letter] ?? letter
    if (s === 'ˈ') stress = 2
    else if (s === 'ˌ') stress = 1
    else if (EN_VOWELS[s]) {
      all.push({ s, stress })
      stress = 0
    } else if (EN_CONSONANTS[s]) all.push({ s, stress: 0 })
  }
  if (!all.length) return
  const vowelAt = (i: number) => !!EN_VOWELS[all[i]?.s ?? '']
  if (!all.some((_, i) => vowelAt(i))) all.push({ s: 'ə', stress: 0 })
  const vowels = all.flatMap((_, i) => (vowelAt(i) ? [i] : []))
  const last = vowels.at(-1)!
  all.forEach((sound, i) => {
    // l and r after a vowel are other sounds than before one
    if (i && !vowelAt(i + 1) && (sound.s === 'l' || (sound.s === 'ɹ' && vowelAt(i - 1))))
      sound.s = `-${sound.s}`
  })
  // the consonants before a vowel belong to it: one, or a cluster that can start a word
  const starts = vowels.map((v, k) => {
    if (!k) return 0
    let first = v
    while (
      first > vowels[k - 1]! + 1 &&
      (first === v || /^(s[ptk]|[ptkbdɡf][ɹlw])$/.test(all[first - 1]!.s + all[first]!.s))
    )
      first--
    return first
  })
  let k = -1
  all.forEach(({ s }, i) => {
    if (starts[k + 1] === i) {
      k++
      syllables.push({
        first: parts.length,
        vowel: 0,
        stress: all[vowels[k]!]!.stress,
        end: k === vowels.length - 1 ? end : '',
      })
    }
    const stressed = all[vowels[k]!]!.stress
    const final = !!end && i >= last
    const inWord = all[i + 1]?.s ?? ''
    const after = inWord || next
    const vowel = EN_VOWELS[s]
    if (vowel) {
      syllables.at(-1)!.vowel = parts.length
      const [base, min, loud, shape] = vowel
      let share = [0.4, 0.62, 1][stressed]!
      if (i !== last) share *= 0.82
      if (final) share *= 1.45
      // a vowel is short before p t k f s, long before voiced sounds
      if (/^[ptkʧ]$/.test(inWord)) share *= 0.72
      else if (/^[fsʃθ]$/.test(inWord)) share *= 0.85
      else if (/^[bdɡvzʒðʤ]$/.test(inWord)) share *= final ? 1.2 : 1.08
      const length = Math.max(min * (stressed ? 1 : 0.8), min + (base - min) * share)
      parts.push({
        vowel: (after === '-ɹ' && sounds.EN_BEFORE_R[s]) || shape,
        length: (length / 1000) * EN_PACE + 0.5 * (parts.at(-1)?.breath ?? 0),
        loud: loud * [0.7, 0.82, 1][stressed]! * (final ? 0.9 : 1),
        ease: (stressed === 2 ? 0.85 : 1.15) + (final ? 0.35 : 0),
        nasal: /^[mnŋ]$/.test(after) ? 0.45 : 0,
      })
      return
    }
    const [base, min, breath = 0] = EN_CONSONANTS[s]!
    let share = stressed === 2 ? 1 : 0.65
    if (!vowelAt(i + 1) || (i && !vowelAt(i - 1))) share *= 0.6
    if (final) share *= 1.5
    const part: Part = {
      consonant: CONSONANTS[s],
      length: ((min + (base - min) * share) / 1000) * EN_PACE,
      loud: stressed === 2 ? 1 : 0.88,
      ease: 1.2,
    }
    parts.push(part)
    if (part.consonant!.kind !== 'stop') return
    const [breathed, hissed] = [/[ptk]/.test(s), sounds.HISS_OF[s]]
    part.breath = breath / 1000
    if (breathed && i && all[i - 1]!.s === 's') part.breath = 0.014
    else if (breathed && i > last) part.breath = 0.022
    else if (breathed && !stressed) part.breath *= 0.75
    part.burst = i <= last ? 1 : breathed ? 0.55 : 0.3
    // a stop before another, or before m and n, opens without a sound of its own
    if (i > last && !hissed && /^[pbtdkɡʧʤmnT]$/.test(after)) {
      part.burst = /[mn]/.test(after) ? 0.25 : 0
      part.breath = 0
      part.length *= after === s ? 0.45 : 0.85
    }
    part.hiss = hissed
    // the breath needs a place of its own where no vowel follows
    if (!EN_VOWELS[after] && part.breath) parts.push(quiet(hissed ? 0.08 : part.breath))
  })
}

/** seconds a rime lasts, by tone */
const RIME = [0, 0.205, 0.21, 0.215, 0.19, 0.12]

/** one Chinese word: syllables of an initial, a final and a tone digit */
function mandarin(word: string, end: string, parts: Part[], syllables: Syllable[]) {
  const list = [...word.matchAll(/([ㄅ-ㄙ](?=\D))?([^\d/])(R?)([1-5])/gu)].filter(
    ([, , final]) => ZH_FINALS[final!],
  )
  list.forEach(([, initial, final, curled, digit], k) => {
    const [vowel, coda, glide] = ZH_FINALS[final!]!
    const lastOne = k === list.length - 1
    const mark = lastOne ? end : ''
    const tone = Number(digit)
    const light = tone === 5
    const first = parts.length
    const [consonant, base, breath = 0, hiss]: Partial<sounds.Initial> =
      ZH_INITIALS[initial ?? ''] ?? (glide ? [glide, 60] : [])
    if (consonant)
      parts.push({
        consonant: CONSONANTS[consonant],
        length: (base! / 1000) * (light ? 0.75 : k ? 0.92 : 1.05),
        loud: light ? 0.8 : 1,
        ease: 1.2,
        breath: (breath / 1000) * (light ? 0.8 : 1),
        burst: breath ? 1 : undefined,
        hiss,
      })
    let rime = RIME[tone]!
    if (mark) rime *= light ? 1.7 : tone === 3 ? 1.6 : 1.42
    else if (lastOne) rime *= 1.08
    // the tongue curls in place of a nasal
    const close = curled ? '-ɹ' : coda
    if (vowel.length > 2 || close) rime *= 1.08
    rime += 0.45 * (parts.at(-1)?.breath ?? 0)
    const closing = close ? Math.min(0.085, rime * 0.3) * (mark ? 1.2 : 1) : 0
    syllables.push({ first, vowel: parts.length, stress: light ? 0 : 2, tone, end: mark })
    parts.push({
      vowel,
      length: rime - closing,
      loud:
        (sounds.CLOSE.includes(final!) ? 1.15 : 1) *
        (light ? 0.7 : tone === 3 ? 0.85 : 1) *
        (mark ? 0.92 : 1),
      ease: (light ? 1.5 : tone === 3 ? 1.15 : 1) + (mark ? 0.3 : 0),
      nasal: coda ? 0.75 : 0,
    })
    if (close)
      parts.push({
        consonant: CONSONANTS[close],
        length: closing,
        loud: light ? 0.7 : 0.95,
        ease: 1.3,
      })
  })
}

/** the pitch targets of one clause; `stop` is where its last sound ends */
function clausePitch(clause: Syllable[], timed: Sound[], stop: number): Target[] {
  const out: Target[] = []
  const count = clause.length
  const end = clause.at(-1)!.end
  const [asks, goesOn] = [end === '?', /[,—]/.test(end)]
  const main = Math.max(
    clause.map((s) => s.stress === 2 && !s.tone).lastIndexOf(true),
    clause.some((s) => s.tone || s.stress === 2) ? -1 : count - 1,
  )
  clause.forEach((s, i) => {
    const at = timed[s.first]!.from
    const vowel = timed[s.vowel]!
    const lastOne = i === count - 1
    const until = lastOne ? stop : timed[clause[i + 1]!.first]!.from
    const x = i / Math.max(1, count - 1)
    let down = 0
    const add = (time: number, pitch: number, slope: number, rate: number) =>
      out.push({ at: time, pitch: pitch - down, slope, rate })
    if (s.tone) {
      down = asks ? 0.8 * x - 0.8 : 2.2 * x
      const inVowel = (share: number) => vowel.from + (until - vowel.from) * share
      if (s.tone === 1) add(at, 7.2, 0, 42)
      else if (s.tone === 2) {
        add(at, 1.4, 0, 45)
        add(inVowel(0.22), 7.4, 30, 40)
      } else if (s.tone === 3) {
        // only a last third tone rises again
        add(at, lastOne ? -3.6 : -3.4, lastOne ? -6 : -8, 42)
        if (lastOne) add(inVowel(0.6), 1.6 + down * 0.5, 24, 40)
      } else if (s.tone === 4) {
        add(at, 8.6, 0, 55)
        add(inVowel(0.18), lastOne ? -3 : -0.8, -45, 36)
      } else {
        const light = [1.2, 1.2, 2, 2.8, -1.5, 1.2][clause[i - 1]?.tone ?? 0]!
        if (asks && lastOne) add(at, light + 4, 6, 34)
        else add(at, light, -6, 28)
      }
      return
    }
    const top = 7.6 - 2.4 * x
    if (i < main && s.stress === 2) add(at, top, 4, 38)
    else if (i < main || main < 0) add(at, (s.stress ? 2 : 0.8) - 1.6 * x, -3, 34)
    else if (i > main) {
      const rest = (i - main) / (count - 1 - main)
      if (asks) add(at, 3 + 6.5 * rest, 14, 36)
      else if (goesOn) add(at, 1 + 2 * rest, 4, 32)
      else add(at, -1.5 - 2.5 * rest, -5, 32)
    } else if (asks) {
      // low on the last stressed syllable, then up to the end
      add(at, 0.5, 0, 38)
      if (lastOne) add(vowel.from + (vowel.to - vowel.from) * 0.35, 9.5, 22, 38)
    } else {
      add(at, top + 0.6, 6, 42)
      if (!lastOne) return
      const turn = vowel.from + Math.max(0.07, (vowel.to - vowel.from) * 0.4)
      if (goesOn) {
        add(turn, -0.5, -10, 32)
        add(Math.max(turn + 0.1, until - 0.12), 3, 14, 34)
      } else add(turn, -4, -12, 32)
    }
  })
  out.at(-1)!.until = stop
  return out
}

export interface Spoken {
  audio: Float32Array
  /** each word's sounds, and each sound's length in samples */
  spans: WordTokens[]
  lengths: number[]
}

/** One chunk of words spoken. A symbol without a sound is passed over. */
export function speakWords(words: readonly PhonemeWord[], speed = 1): Spoken {
  const parts: Part[] = [quiet(0.1)]
  const syllables: Syllable[] = []
  const pauses = (w: PhonemeWord) => PAUSE[w.phonemes] !== undefined
  const spans = words.map((word, i): WordTokens => {
    const first = parts.length
    if (pauses(word)) parts.push(quiet(PAUSE[word.phonemes]!))
    if (pauses(word) || word.punct) return { word, first, end: parts.length }
    const following = words.slice(i + 1).find((w) => pauses(w) || (!w.punct && w.phonemes))
    const end = following ? (pauses(following) ? following.phonemes : '') : '.'
    // a number is one word of several: "twenty five"
    const pieces = word.phonemes.split(' ').filter(Boolean)
    pieces.forEach((piece, k) => {
      const then = pieces[k + 1] ?? (end ? '' : following!.phonemes)
      const mark = k === pieces.length - 1 ? end : ''
      if (/\d/.test(piece)) mandarin(piece, mark, parts, syllables)
      else english(piece, mark, /[^ˈˌ]/u.exec(then)?.[0] ?? '', parts, syllables)
    })
    return { word, first, end: parts.length }
  })
  parts.push(quiet(0.2))

  let time = 0
  const timed = parts.map(({ length, ...part }): Sound => {
    const from = time
    // whole samples, so a word's times are those of its sounds exactly
    time += Math.round((length / speed) * SAMPLE_RATE) / SAMPLE_RATE
    return { ...part, breath: part.breath && part.breath / speed, from, to: time }
  })
  const pitch: Target[] = [{ at: 0, pitch: 2, slope: 0, rate: 30 }]
  for (let from = 0; from < syllables.length;) {
    let to = from
    while (!syllables[to]!.end && to < syllables.length - 1) to++
    const clause = syllables.slice(from, to + 1)
    const start = timed[clause[0]!.first]!.from
    const pause = timed.find((s, i) => i > clause.at(-1)!.vowel && s.consonant?.kind === 'pause')!
    // a new clause starts afresh, not from where the last one fell to
    if (from) pitch.push({ at: start - 0.12 / speed, pitch: 2, slope: 0, rate: 45 })
    pitch.push(...clausePitch(clause, timed, pause.from))
    from = to + 1
  }
  return {
    audio: render(timed, pitch),
    spans,
    lengths: timed.map((s) => Math.round((s.to - s.from) * SAMPLE_RATE)),
  }
}
