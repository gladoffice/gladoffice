// SPDX-License-Identifier: Apache-2.0
const SHOWN = 5
const LENGTH = 60

const quote = (text: string) => {
  const chars = [...text]
  return `"${chars.length > LENGTH ? `${chars.slice(0, LENGTH).join('')}…` : text}"`
}

const hasLetter = (text: string) => /\p{L}/u.test(text)

// Mark whole words on both sides of the search, leaving scripts without spaces alone.
const word =
  /(?:(?![\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}])[\p{L}\p{M}\p{N}_])+/gu
const plain = (text: string) => text.replace(/\s+/g, ' ').toLowerCase().replace(word, '\0$&\0')

/** The `texts` that a search of `text`, the text a PDF has as text, does not find. */
export function absentFrom(texts: readonly string[], text: string): string[] {
  const all = plain(text)
  const absent = new Set([...new Set(texts)].filter((one) => !all.includes(plain(one))))
  return texts.filter((one) => absent.has(one))
}

/**
 * A PDF's `pictureTexts` as its export names them, in the app and on the command line
 * (docs/spec/conversions.md, Export front door): each once, the first five; '' for none.
 */
export function pictureTextSample(texts: readonly string[]): string {
  // an axis would fill the few places with its numbers
  const all = [...new Set(texts)].sort((a, b) => Number(hasLetter(b)) - Number(hasLetter(a)))
  return `${all.slice(0, SHOWN).map(quote).join(', ')}${all.length > SHOWN ? ', …' : ''}`
}
