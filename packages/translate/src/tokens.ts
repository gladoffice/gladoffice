// SPDX-License-Identifier: Apache-2.0
// What the engine may spoil and no translation changes (docs/spec/translate-offline.md, What stays):
// addresses, {{fields}} and product codes.

const TOKEN = new RegExp(
  [
    String.raw`\{\{[^{}]*\}\}`,
    // ASCII only: Chinese goes on without a space after an address
    String.raw`(?:https?:\/\/|www\.)(?:(?![<>"])[!-~])*(?:(?![<>"'.,;:!?)\]}])[!-~])`,
    String.raw`[\w.+-]+@[\w-]+(?:\.[\w-]+)+`,
    // AB-1234, WH-1000XM4, B-4711; not Q3 or FY2026, which languages write in their own way
    String.raw`(?<![\w-])(?!FY|CY)(?:[A-Z]{2,}|[A-Z](?=[-_]?\d{3}))(?=[\w./-]*\d\d)\w*(?:[-_./]\w+)*`,
  ].join('|'),
  'g',
)
const plain = (marked: string) => marked.replace(/<[^>]*>/g, '')

export const isOnlyTokens = (marked: string): boolean =>
  !/\p{L}/u.test(plain(marked).replace(TOKEN, ''))

export const keepsTokens = (marked: string, translation: string): boolean => {
  const answer = plain(translation)
  return (plain(marked).match(TOKEN) ?? []).every((token) => answer.includes(token))
}
