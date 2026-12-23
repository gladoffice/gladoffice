// SPDX-License-Identifier: Apache-2.0
// Whisper's byte-level BPE (docs/spec/stt.md, 2), read from the model's `multilingual.tiktoken`
// (each line a token's bytes in base64 and its rank, which is its id), and the special tokens
// that follow the vocabulary.

/** Whisper's languages in its token order (whisper/tokenizer.py); `yue` only in v3 models */
export const LANGUAGES = [
  'en', 'zh', 'de', 'es', 'ru', 'ko', 'fr', 'ja', 'pt', 'tr', 'pl', 'ca', 'nl', 'ar', 'sv',
  'it', 'id', 'hi', 'fi', 'vi', 'he', 'uk', 'el', 'ms', 'cs', 'ro', 'da', 'hu', 'ta', 'no',
  'th', 'ur', 'hr', 'bg', 'lt', 'la', 'mi', 'ml', 'cy', 'sk', 'te', 'fa', 'lv', 'bn', 'sr',
  'az', 'sl', 'kn', 'et', 'mk', 'br', 'eu', 'is', 'hy', 'ne', 'mn', 'bs', 'kk', 'sq', 'sw',
  'gl', 'mr', 'pa', 'si', 'km', 'sn', 'yo', 'so', 'af', 'oc', 'ka', 'be', 'tg', 'sd', 'gu',
  'am', 'yi', 'lo', 'uz', 'fo', 'ht', 'ps', 'tk', 'nn', 'mt', 'sa', 'lb', 'my', 'bo', 'tl',
  'mg', 'as', 'tt', 'haw', 'ln', 'ha', 'ba', 'jw', 'su', 'yue',
] as const // prettier-ignore

/** languages written without spaces: their words are split at characters */
export const UNSPACED = new Set(['zh', 'ja', 'th', 'lo', 'my', 'km', 'yue'])

/** the base vocabulary of the multilingual models (99 languages) */
const BASE_VOCAB = 51865

/** the special tokens' ids; a v3 vocabulary has one more language, which shifts the rest */
export function specials(nVocab: number) {
  const shift = nVocab - BASE_VOCAB
  const languages = 99 + shift
  return {
    eot: 50257,
    sot: 50258,
    firstLanguage: 50259,
    languages,
    translate: 50358 + shift,
    transcribe: 50359 + shift,
    sotPrev: 50361 + shift,
    noSpeech: 50362 + shift,
    noTimestamps: 50363 + shift,
    timestampBegin: 50364 + shift,
  }
}
export type Specials = ReturnType<typeof specials>

const PRE_TOKENS = /'s|'t|'re|'ve|'m|'ll|'d| ?\p{L}+| ?\p{N}+| ?[^\s\p{L}\p{N}]+|\s+(?!\S)|\s+/gu

/** a byte string as one char per byte, the key of the rank table */
const key = (bytes: Uint8Array) => String.fromCharCode(...bytes)

export interface Tokenizer {
  specials: Specials
  /** text tokens (below `eot`) as text; a cut character shows as U+FFFD */
  decode(tokens: readonly number[]): string
  encode(text: string): number[]
  /** a language's token, or undefined when the model has no such language */
  languageToken(code: string): number | undefined
  /** words and their tokens (whisper's split_to_word_tokens) */
  splitWords(tokens: readonly number[], language: string): { words: string[]; tokens: number[][] }
}

export function parseVocab(text: string): Uint8Array[] {
  const out: Uint8Array[] = []
  for (const line of text.split('\n')) {
    const [b64, rank] = line.split(' ')
    if (!b64 || !rank) continue
    // the file writes token 50256's empty bytes as a lone "=", which atob refuses
    out[Number(rank)] = Uint8Array.from(atob(b64.replace(/=+$/, '')), (c) => c.charCodeAt(0))
  }
  return out
}

export function tokenizer(vocab: readonly Uint8Array[], nVocab: number): Tokenizer {
  const ranks = new Map<string, number>()
  vocab.forEach((bytes, id) => ranks.set(key(bytes), id))
  const ids = specials(nVocab)
  const utf8 = new TextDecoder()
  const encoder = new TextEncoder()

  const decode = (tokens: readonly number[]) => {
    const parts = tokens.filter((t) => t < ids.eot).map((t) => vocab[t]!)
    const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
    let at = 0
    for (const p of parts) {
      bytes.set(p, at)
      at += p.length
    }
    return utf8.decode(bytes)
  }

  // tiktoken's byte-pair merge: the adjacent pair with the lowest rank merges first
  const bpe = (bytes: Uint8Array): number[] => {
    let parts = [...bytes].map((b) => String.fromCharCode(b))
    for (;;) {
      let best = -1
      let bestRank = Infinity
      for (let i = 0; i < parts.length - 1; i++) {
        const rank = ranks.get(parts[i]! + parts[i + 1]!)
        if (rank !== undefined && rank < bestRank) [best, bestRank] = [i, rank]
      }
      if (best < 0) break
      parts = [...parts.slice(0, best), parts[best]! + parts[best + 1]!, ...parts.slice(best + 2)]
    }
    return parts.map((p) => ranks.get(p)!)
  }

  const encode = (text: string) =>
    [...text.matchAll(PRE_TOKENS)].flatMap(([piece]) => {
      const bytes = encoder.encode(piece)
      const whole = ranks.get(key(bytes))
      return whole === undefined ? bpe(bytes) : [whole]
    })

  // whisper's split_tokens_on_unicode: a word ends where its bytes are whole characters
  const onUnicode = (tokens: readonly number[]) => {
    const words: string[] = []
    const groups: number[][] = []
    let current: number[] = []
    for (const token of tokens) {
      current.push(token)
      const text = decode(current)
      if (!text.includes('�') || token >= ids.eot) {
        words.push(text)
        groups.push(current)
        current = []
      }
    }
    return { words, tokens: groups }
  }

  const PUNCTUATION = /^[!-/:-@[-`{-~]+$/

  return {
    specials: ids,
    decode,
    encode,
    languageToken(code) {
      const index = (LANGUAGES as readonly string[]).indexOf(code)
      return index >= 0 && index < ids.languages ? ids.firstLanguage + index : undefined
    },
    splitWords(tokens, language) {
      const pieces = onUnicode(tokens)
      if (UNSPACED.has(language)) return pieces
      const words: string[] = []
      const groups: number[][] = []
      pieces.words.forEach((piece, i) => {
        const group = pieces.tokens[i]!
        const starts =
          group[0]! >= ids.eot || piece.startsWith(' ') || PUNCTUATION.test(piece.trim())
        if (starts || !words.length) {
          words.push(piece)
          groups.push([...group])
        } else {
          words[words.length - 1] += piece
          groups.at(-1)!.push(...group)
        }
      })
      return { words, tokens: groups }
    },
  }
}

/**
 * Tokens never sampled (whisper's non_speech_tokens with the default suppression): speaker
 * tags, music notes and brackets that are not speech, and the task tokens.
 */
export function suppressedTokens(tok: Tokenizer): Set<number> {
  const symbols = [
    ...'"#()*+/:;<=>@[\\]^_`{|}~「」『』',
    ...'<< >> <<< >>> -- --- -( -[ (\' (" (( )) ((( ))) [[ ]] {{ }} ♪♪ ♪♪♪'.split(' '),
  ]
  const notes = [...'♩♪♫♬♭♮♯']
  const out = new Set([tok.encode(' -')[0]!, tok.encode(" '")[0]!])
  for (const symbol of [...symbols, ...notes])
    for (const tokens of [tok.encode(symbol), tok.encode(' ' + symbol)])
      if (tokens.length === 1 || notes.includes(symbol)) out.add(tokens[0]!)
  const s = tok.specials
  for (const t of [s.translate, s.transcribe, s.sot, s.sotPrev, s.sotPrev - 1, s.noSpeech])
    out.add(t)
  return out
}
