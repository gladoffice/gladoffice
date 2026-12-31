// SPDX-License-Identifier: Apache-2.0
// What must come back letter by letter (docs/spec/translate-offline.md, What stays): addresses,
// {{fields}} and product codes.

const TOKEN = new RegExp(
  [
    String.raw`\{\{[^{}]*\}\}`,
    // ASCII only: Chinese goes on without a space after an address
    String.raw`(?:https?:\/\/|www\.)(?:(?![<>"])[!-~])*(?:(?![<>"'.,;:!?)\]}])[!-~])`,
    String.raw`[\w.+-]+@[\w-]+(?:\.[\w-]+)+`,
    // A code stands alone, in capitals with three digits or more (AB-1234, WH-1000XM4). Languages
    // write the rest in their own way: ISO-9001-Zertifizierung, COVID-19, Q3, FY2026, Q3-2026.
    String.raw`(?<![\w-])(?![A-Z]*\d?[-_./]?(?:19|20)\d\d(?![\w-]))(?=(?:[A-Z_./-]*\d){3})[A-Z][A-Z\d]*(?:[-_./][A-Z\d]+)*(?![\w-])`,
  ].join('|'),
  'g',
)

/** the words without their marks; a thing in the line, such as a break, parts two words */
export const plain = (marked: string): string =>
  marked.replace(/<\d+\/>/g, ' ').replace(/<[^>]*>/g, '')

export const isOnlyTokens = (marked: string): boolean =>
  !/\p{L}/u.test(plain(marked).replace(TOKEN, ''))

export const keepsTokens = (marked: string, translation: string): boolean => {
  const answer = plain(translation)
  return (plain(marked).match(TOKEN) ?? []).every((token) => answer.includes(token))
}
