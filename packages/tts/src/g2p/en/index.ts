// SPDX-License-Identifier: Apache-2.0
/**
 * English text to Kokoro phonemes (docs/spec/tts.md, 4): misaki's American symbols from
 * CMUdict, our own normalisation and rules. `loadEnData` reads the lexicon built by
 * tools/tts/en/build.mjs (packages/tts/files/en/); `enG2P` reads a sentence, a phrase or a
 * single word (the Chinese G2P hands it Latin-script runs).
 */
import type { PhonemeWord } from '../types'
import { type EnData, type WordContext, wordPhonemes } from './lexicon'
import { applyStress, spelled, suffixS, VOWELS } from './stress'
import { type Piece, pieces } from './text'
import { LETTERS } from './words'

/** the files of packages/tts/files/en/ by name, as text or bytes */
type EnFiles = Readonly<Record<string, string | Uint8Array>>

/** the G2P data from its files (lexicon.txt: "word code" lines) */
export function loadEnData(files: EnFiles): EnData {
  const raw = files['lexicon.txt']
  if (raw === undefined) throw new Error('tts en: lexicon.txt is missing')
  const text = typeof raw === 'string' ? raw : new TextDecoder().decode(raw)
  const lexicon = new Map<string, string>()
  let from = 0
  while (from < text.length) {
    let to = text.indexOf('\n', from)
    if (to < 0) to = text.length
    const space = text.indexOf(' ', from)
    if (space > from && space < to) lexicon.set(text.slice(from, space), text.slice(space + 1, to))
    from = to + 1
  }
  return { lexicon }
}

const CONSONANTS = new Set('bdfhjklmnpstvwzðŋɡɹɾʃʒʤʧθT')
const PAUSES = new Set(';:,.!?—…')

/** whether these phonemes start with a vowel; null for a pause; undefined when silent */
function startsWithVowel(ps: string): boolean | null | undefined {
  for (const c of ps) {
    if (PAUSES.has(c)) return null
    if (VOWELS.has(c)) return true
    if (CONSONANTS.has(c)) return false
  }
  return undefined
}

const NEUTRAL: WordContext = { prev: '', next: '', nextVowel: false }

function sayPhonemes(piece: Extract<Piece, { kind: 'say' }>, data: EnData): string {
  if (piece.spell !== undefined) return spelled([...piece.spell].map((c) => LETTERS[c] ?? ''))
  const ps = piece.words.map((w) =>
    w === 'point'
      ? applyStress(wordPhonemes(w, data, NEUTRAL), -2)
      : wordPhonemes(w, data, NEUTRAL),
  )
  if (piece.s && ps.length) ps[ps.length - 1] = suffixS(ps[ps.length - 1] ?? '')
  return ps.join(' ')
}

/** English text as words and marks with their phonemes and their spans in `text` */
export function enG2P(text: string, data: EnData): PhonemeWord[] {
  const list = pieces(text)
  const words: PhonemeWord[] = list.map((p, i) => {
    const after = text[p.end]
    const following = list[i + 1]
    // a space after a spoken piece, and between two spoken pieces written together (42.5%)
    const spoken = p.kind !== 'punct' && following !== undefined && following.kind !== 'punct'
    const join = (after !== undefined && /\s/.test(after)) || spoken ? ' ' : ''
    return {
      text: text.slice(p.start, p.end),
      start: p.start,
      end: p.end,
      phonemes: '',
      join,
      ...(p.kind === 'punct' ? { punct: true } : {}),
    }
  })
  // right to left, as misaki does, so that "the", "a" and "to" know the next sound
  let nextVowel: boolean | null = null
  let next = ''
  for (let i = list.length - 1; i >= 0; i--) {
    const piece = list[i]
    const out = words[i]
    if (!piece || !out) continue
    if (piece.kind === 'punct') out.phonemes = piece.mark
    else if (piece.kind === 'say') out.phonemes = sayPhonemes(piece, data)
    else {
      const before = list[i - 1]
      const prev = before?.kind === 'word' ? before.word.toLowerCase() : ''
      out.phonemes = wordPhonemes(piece.word, data, { prev, next, nextVowel })
    }
    const v = startsWithVowel(out.phonemes)
    if (v !== undefined) nextVowel = v
    if (!out.phonemes && i > 0) {
      // a silent piece (a stray symbol) passes its space to the piece before it
      const before = words[i - 1]
      const after = words[i + 1]
      if (before && !before.join)
        before.join =
          out.join || (list[i - 1]?.kind !== 'punct' && after?.phonemes && !after.punct ? ' ' : '')
      out.join = ''
    }
    if (piece.kind !== 'punct' || piece.mark)
      next =
        piece.kind === 'word'
          ? piece.word.toLowerCase()
          : piece.kind === 'say'
            ? (piece.words[0] ?? '')
            : ''
  }
  return words
}
