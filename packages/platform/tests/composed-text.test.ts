// SPDX-License-Identifier: Apache-2.0
// The text Find compares, and the way back to the text as stored
// (docs/spec/editors/design-formatting.md, Find and Replace).
import { expect, it } from 'vitest'
import { composedText } from '../src/composed-text'

const ACUTE = '\u0301'

/** the parts of `text` that Find takes for `query` */
function found(text: string, query: string) {
  const whole = composedText(text)
  const needle = query.normalize('NFC')
  const out: string[] = []
  for (let at = whole.text.indexOf(needle); at >= 0; at = whole.text.indexOf(needle, at + 1)) {
    const range = whole.range(at, at + needle.length)
    if (range) out.push(text.slice(range.start, range.end))
  }
  return out
}

it('an accent stored as its own character is found, and the range covers it', () => {
  expect(found(`un cafe${ACUTE} noir`, 'caf\u00e9')).toEqual([`cafe${ACUTE}`])
  expect(found('un caf\u00e9 noir', `cafe${ACUTE}`)).toEqual(['caf\u00e9'])
  // text after it keeps its place
  expect(found(`cafe${ACUTE} noir`, 'noir')).toEqual(['noir'])
  // Korean as macOS stores file names
  expect(found('\ud55c\uae00 a'.normalize('NFD'), '\uae00')).toEqual(['\uae00'.normalize('NFD')])
})

it('a letter is not found in the accented letter that starts with it', () => {
  expect(found(`cafe${ACUTE} e`, 'e')).toEqual(['e'])
})

it('a letter keeps being found under marks that only change their order', () => {
  const [beh, shadda, fatha] = ['\u0628', '\u0651', '\u064e'] as const
  expect(found(beh + shadda + fatha, beh)).toEqual([beh])
  expect(found(beh + shadda + fatha, beh + fatha + shadda)).toEqual([beh + shadda + fatha])
})

it('every range composes to the text matched, in any mix of letters and marks', () => {
  const parts = ['a', 'e', '\u00e9', ACUTE, '\u0323', '\u0302', '\u1100', '\u1161', '\u11a8']
  parts.push('\uac00', '\u212b', '\u0958', '\u{1d15e}', '\u{2f800}', '\u0628', '\u0651', '\u064e')
  let seed = 7
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  const wrong: unknown[] = []
  // a query is whole characters, so a match never cuts a surrogate pair
  const between = (s: string, i: number) => !/^[\udc00-\udfff]/.test(s.slice(i))
  for (let run = 0; run < 3000; run++) {
    const text = Array.from({ length: 1 + next(7) }, () => parts[next(parts.length)]).join('')
    const { text: whole, range } = composedText(text)
    for (let a = 0; a <= whole.length; a++)
      for (let b = a; b <= whole.length; b++) {
        const at = between(whole, a) && between(whole, b) ? range(a, b) : null
        if (at && text.slice(at.start, at.end).normalize('NFC') !== whole.slice(a, b))
          wrong.push([text, a, b])
      }
    if (range(0, whole.length)?.end !== text.length) wrong.push(text)
  }
  expect(wrong).toEqual([])
})

it('every character Unicode composes maps back whole', () => {
  const wrong: string[] = []
  for (let code = 0; code <= 0x10ffff; code++) {
    if (code >= 0xd800 && code <= 0xdfff) continue
    const char = String.fromCodePoint(code)
    const stored = char.normalize('NFD')
    if (stored === char) continue
    const { text, range } = composedText(`${stored}x`)
    const at = range(text.length - 1, text.length)
    if (at?.start !== stored.length || range(0, text.length - 1)?.end !== stored.length)
      wrong.push(code.toString(16))
  }
  expect(wrong).toEqual([])
})
