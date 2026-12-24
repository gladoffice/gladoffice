// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { caseText, shownCase } from '../src/text-case'

const cased = (text: string, mode: string, lang?: string) =>
  caseText(text, mode, lang)?.join('') ?? text

afterEach(() => document.body.replaceChildren())

describe('text-transform in exports', () => {
  it('capitalize raises the first letter of each word only, as the browser does', () => {
    expect(cased("don't stop, o'clock (now) well-known 3d", 'capitalize')).toBe(
      "Don't Stop, O'clock (Now) Well-Known 3d",
    )
    // the letters after the first stay as typed, and a combining mark starts no word
    expect(cased('e\u0301te\u0301 iPHONE élan', 'capitalize')).toBe('E\u0301te\u0301 IPHONE Élan')
    // title case, not capitals: one letter of a ligature, and Georgian has none
    expect(cased('ßa ﬁn ქართული', 'capitalize')).toBe('Ssa Fin ქართული')
  })

  it('the language of the text decides the letters', () => {
    expect(cased('istanbul ILIK', 'capitalize', 'tr')).toBe('İstanbul ILIK')
    expect(cased('ILIK', 'lowercase', 'tr')).toBe('ılık')
    expect(cased('istanbul', 'uppercase', 'not a tag')).toBe('ISTANBUL')
    // a sigma that ends its word
    expect(cased('ΟΔΟΣ', 'lowercase')).toBe('οδος')
  })

  it('answers by the offset in the text, and nothing where nothing changes', () => {
    expect(caseText('😀ß', 'uppercase')).toEqual(['😀', '', 'SS'])
    expect(caseText('As typed', 'none')).toBeNull()
  })

  it('a word that begins in another span is one word; a line break or a block ends it', () => {
    const style = 'text-transform: capitalize'
    document.body.innerHTML =
      `<p><b style="${style}">hel</b><!-- --><i><u style="${style}">lo you</u></i><br>` +
      `<b style="${style}">there</b></p><p style="${style}">next</p>`
    const shown = (selector: string) =>
      shownCase(document.querySelector(selector)!.firstChild as Text)!.join('')
    expect(['p > b', 'u', 'br + b', 'p + p'].map(shown)).toEqual(['Hel', 'lo You', 'There', 'Next'])
  })
})
