// SPDX-License-Identifier: Apache-2.0
import { sentencePieces } from './sentences'

export type TextCase = 'upper' | 'lower' | 'title' | 'sentence'

/** Letters, digits and marks, with an apostrophe inside: `don’t` is one word, `well-known` two. */
const WORD = /[\p{L}\p{N}\p{M}]+(?:['’ʼ][\p{L}\p{N}\p{M}]+)*/gu

/** What an English title leaves small, unless it begins or ends with it. */
const SMALL_ENGLISH = new Set(
  'a an the and but for nor or so yet as at by in of off on out per to up via vs'.split(' '),
)
const TITLE_PARTS = /[:;?!—–\n\r]/

/**
 * `text` in another case by the rules of `language`: i and İ of Turkish, the IJ of Dutch, the
 * small words of an English title. In every language ß becomes SS, and a Greek sigma at the end
 * of its word takes its own form.
 */
export function changeCase(text: string, to: TextCase, language: string): string {
  if (to === 'upper') return text.toLocaleUpperCase(language)
  if (to === 'lower') return text.toLocaleLowerCase(language)
  return to === 'title' ? titleCase(text, language) : sentenceCase(text, language)
}

const isLanguage = (language: string, code: string) => language.split('-')[0] === code

function capitalised(word: string, language: string): string {
  const lower = word.toLocaleLowerCase(language)
  if (isLanguage(language, 'nl') && lower.startsWith('ij')) return `IJ${lower.slice(2)}`
  const first = String.fromCodePoint(lower.codePointAt(0)!)
  // Georgian has capitals, but no word that only begins with one
  if (/\p{Script=Georgian}/u.test(first)) return lower
  // ß is SS in capitals, but Ss before small letters
  const [head, ...rest] = first.toLocaleUpperCase(language)
  return head + rest.join('').toLocaleLowerCase(language) + lower.slice(first.length)
}

function titleCase(text: string, language: string): string {
  const small = isLanguage(language, 'en') ? SMALL_ENGLISH : undefined
  // a text all in capitals is shouting; in any other, NASA and iPhone are written as they are meant
  const keeps = /\p{Ll}/u.test(text)
  const words = [...text.matchAll(WORD)]
  let out = ''
  let at = 0
  words.forEach(({ 0: word, index }, i) => {
    const gap = text.slice(at, index)
    const begins = i === 0 || TITLE_PARTS.test(gap)
    at = index + word.length
    const ends = i === words.length - 1 || TITLE_PARTS.test(text.slice(at, words[i + 1]!.index))
    out += gap
    if (keeps && /\p{Lu}/u.test(word.slice(1))) out += word
    else if (!begins && !ends && small?.has(word.toLowerCase())) out += word.toLowerCase()
    else
      out += capitalised(word, language).replace(
        // o’brien, l’homme, but don’t
        /^(\p{L}['’ʼ])(\p{Ll})/u,
        (_, head: string, letter: string) => head + letter.toLocaleUpperCase(language),
      )
  })
  return out + text.slice(at)
}

function sentenceCase(text: string, language: string): string {
  const english = isLanguage(language, 'en')
  return sentencePieces(text)
    .map((piece) => {
      const lower = piece.toLocaleLowerCase(language)
      const written = english
        ? lower.replace(/(?<![\p{L}\p{N}.])i(?!\.?[\p{L}\p{N}])/gu, 'I')
        : lower
      // a number begins a sentence as well, and has no capital
      return written.replace(
        /^([^\p{L}\p{N}]*)(\p{L}[\p{L}\p{M}]*)/u,
        (_, before: string, word: string) => before + capitalised(word, language),
      )
    })
    .join('')
}
