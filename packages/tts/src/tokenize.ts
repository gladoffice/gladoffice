// SPDX-License-Identifier: Apache-2.0
/**
 * Phonemes to the model's token ids (docs/spec/tts.md, 2): Kokoro v1.1-zh's vocabulary, from
 * the `onnx-community/Kokoro-82M-v1.1-zh-ONNX` export's `config.json`, one symbol per id.
 * The ids are padded with 0 at both ends; a chunk holds at most 510 tokens between the pads.
 * A symbol outside the vocabulary is dropped, as the export's tokenizer does.
 */
import type { PhonemeWord } from './g2p/types'

/** the symbol of each id (the index), `\0` where no symbol has that id */
const SYMBOLS =
  '\0;:,.!?/\0—…"()“” ̃ʣʥʦʨᵝㄓAI\0\0\0\0ㄅO' +
  'ㄆQRSTㄇㄈWㄉYᵊabcdefㄊhijklmnopqrstu' +
  'vwxyzɑɐɒæㄋㄌβɔɕçㄍɖðʤəㄎㄦɛɜㄏㄐɟㄑɡㄒㄔㄕ' +
  'ㄗㄘㄙ月ㄚɨɪʝㄛㄝㄞㄟㄠㄡɯɰŋɳɲɴøㄢɸθœㄣㄤɹㄥɾㄖㄧ' +
  'ʁɽʂʃʈʧㄨʊʋㄩʌɣㄜㄭχʎ十压言ʒʔ阳要阴应用又中ˈˌː穵' +
  '外万ʰ王ʲ为文瓮我35124\0元云ᵻ'

/** symbol → id */
export const VOCAB: ReadonlyMap<string, number> = new Map(
  [...SYMBOLS].flatMap((symbol, id) => (symbol === '\0' ? [] : [[symbol, id] as const])),
)

/** the most tokens between the two pads (the model reads 512 positions) */
export const MAX_TOKENS = 510

/** a word's tokens in a chunk's ids, pads counted: `[first, end)`; empty when it speaks none */
export interface WordTokens {
  word: PhonemeWord
  first: number
  end: number
}

/**
 * The padded ids of words read as one chunk: exactly the phoneme string `phonemeString`
 * makes (each word's phonemes, then its join; trimmed), with each word's token span for its
 * times. The joins belong to no word.
 */
function read(words: readonly PhonemeWord[]): { ids: number[]; spans: WordTokens[] } {
  const text = words.map((w) => w.phonemes + w.join).join('')
  const from = text.length - text.trimStart().length
  const to = text.trimEnd().length
  const ids: number[] = [0]
  const spans: WordTokens[] = []
  let at = 0
  for (const word of words) {
    // every symbol is one UTF-16 unit (the vocabulary is in the Basic Multilingual Plane)
    const own = word.phonemes + word.join
    const first = ids.length
    let end = first
    for (let i = 0; i < own.length; i++) {
      const id = VOCAB.get(own[i]!)
      if (at + i >= from && at + i < to && id !== undefined) ids.push(id)
      if (i === word.phonemes.length - 1) end = ids.length
    }
    spans.push({ word, first, end })
    at += own.length
  }
  ids.push(0)
  return { ids, spans }
}

/** how many tokens the words make between the pads */
export const tokenCount = (words: readonly PhonemeWord[]): number => read(words).ids.length - 2

/** the padded ids and each word's span; more than 510 tokens is refused */
export function tokenizeWords(words: readonly PhonemeWord[]): {
  ids: number[]
  spans: WordTokens[]
} {
  const out = read(words)
  const count = out.ids.length - 2
  if (count > MAX_TOKENS)
    throw new RangeError(`${count} tokens is more than the model reads (${MAX_TOKENS})`)
  return out
}

/** a phoneme string's padded ids; more than 510 tokens is refused */
export const tokenize = (phonemes: string): number[] =>
  tokenizeWords([{ text: phonemes, start: 0, end: phonemes.length, phonemes, join: '' }]).ids
