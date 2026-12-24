// SPDX-License-Identifier: Apache-2.0
const SHOWN = 5
const LENGTH = 60

const quote = (text: string) => {
  const chars = [...text]
  return `"${chars.length > LENGTH ? `${chars.slice(0, LENGTH).join('')}…` : text}"`
}

const hasLetter = (text: string) => /\p{L}/u.test(text)

/**
 * What a PDF export says of the words that are in its page pictures only (`pictureTexts` of
 * `@gladoffice/pdf-text`; docs/spec/conversions.md, Export front door): none for no such word.
 */
export function pictureTextNote(texts: readonly string[]): string | undefined {
  // an axis would fill the few places with its numbers
  const all = [...new Set(texts)].sort((a, b) => Number(hasLetter(b)) - Number(hasLetter(a)))
  if (!all.length) return undefined
  const count =
    all.length === 1
      ? '1 text of the PDF, which is part of a page picture'
      : `${all.length} texts of the PDF, which are part of the page pictures`
  const shown = all.slice(0, SHOWN).map(quote).join(', ')
  return `search and copy do not find ${count}: ${shown}${all.length > SHOWN ? ', …' : ''}`
}
