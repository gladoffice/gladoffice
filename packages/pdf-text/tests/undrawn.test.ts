// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Characters no face draws stay in the page picture on their own (src/words.ts,
// `keepUndrawnInPicture`), so the rest of their text node is still real text.
import { afterEach, describe, expect, it } from 'vitest'
import { keepUndrawnInPicture } from '../src'

afterEach(() => document.body.replaceChildren())

/** draws Latin, CJK and the punctuation around them; no emoji */
const drawable = (codePoint: number) =>
  codePoint < 0x2000 || (codePoint >= 0x3000 && codePoint < 0xa000)

describe('keepUndrawnInPicture', () => {
  it('wraps only the characters no face draws, a whole emoji at a time', () => {
    document.body.innerHTML = '<p>Read 📚 and 👍🏽 here, 日本語 <b>bold ❤️</b></p>'
    keepUndrawnInPicture(document.body, drawable)
    const marked = [...document.querySelectorAll('[data-pdf-picture-text]')].map(
      (span) => span.textContent,
    )
    expect(marked).toEqual(['📚', '👍🏽', '❤️'])
    // the text reads the same and nothing else moved
    expect(document.body.textContent).toBe('Read 📚 and 👍🏽 here, 日本語 bold ❤️')
    expect(document.querySelector('p')!.firstChild!.textContent).toBe('Read ')
  })

  it('leaves text every character of which is drawn untouched', () => {
    document.body.innerHTML = '<p>Plain text, 中文</p>'
    const before = document.body.innerHTML
    keepUndrawnInPicture(document.body, drawable)
    expect(document.body.innerHTML).toBe(before)
  })

  it('joins neighbouring undrawn characters into one span', () => {
    document.body.innerHTML = '<p>a📚📖b</p>'
    keepUndrawnInPicture(document.body, drawable)
    expect(
      [...document.querySelectorAll('[data-pdf-picture-text]')].map((s) => s.textContent),
    ).toEqual(['📚📖'])
  })
})
