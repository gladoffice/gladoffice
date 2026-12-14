// SPDX-License-Identifier: Apache-2.0
// The behind-text picture search (docs/spec/docs-picture-tab-ui.md): glyphs win over the picture.
import { afterEach, expect, it } from 'vitest'
import { findFloatImageAt } from '../src/editor/extensions/pictures'

const GLYPH = new DOMRect(0, 0, 10, 10)

function page() {
  document.body.innerHTML =
    '<p>ab</p><div class="doc-img-float"><span class="doc-img-wrap"><img></span></div>'
  const text = document.querySelector('p')!.firstChild as Text
  const wrap = document.querySelector<HTMLElement>('.doc-img-wrap')!
  // jsdom has no layout: the glyphs sit in GLYPH and the picture is under every point
  Object.assign(Range.prototype, { getClientRects: () => [GLYPH] })
  Object.assign(document, { elementsFromPoint: () => [wrap] })
  return { text, wrap }
}

afterEach(() => {
  delete (Range.prototype as { getClientRects?: unknown }).getClientRects
  for (const key of ['caretPositionFromPoint', 'caretRangeFromPoint', 'elementsFromPoint']) {
    delete (document as unknown as Record<string, unknown>)[key]
  }
  document.body.innerHTML = ''
})

it('the behind-text picture search finds the glyph through either caret API and never throws without one', () => {
  const { text, wrap } = page()
  // neither API: no glyph is known, so the press reaches the picture
  expect(findFloatImageAt(5, 5)).toBe(wrap)

  Object.assign(document, { caretPositionFromPoint: () => ({ offsetNode: text, offset: 1 }) })
  expect(findFloatImageAt(5, 5)).toBeNull()
  expect(findFloatImageAt(50, 50)).toBe(wrap)
  delete (document as { caretPositionFromPoint?: unknown }).caretPositionFromPoint

  Object.assign(document, {
    caretRangeFromPoint: () => {
      const range = document.createRange()
      range.setStart(text, 1)
      return range
    },
  })
  expect(findFloatImageAt(5, 5)).toBeNull()
  expect(findFloatImageAt(50, 50)).toBe(wrap)
})
