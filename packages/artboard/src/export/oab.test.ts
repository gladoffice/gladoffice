// SPDX-License-Identifier: Apache-2.0
// From artboard (MIT, same author as GladOffice); see NOTICE.
import { describe, expect, it } from 'vitest'
import { parseOab, safeFileName, serializeDoc } from './oab'
import { createDocument, createShape, createText } from '../utils/factory'

describe('.oab round trip', () => {
  it('serializes and parses back an equivalent document', () => {
    const doc = createDocument({ name: 'My Poster', width: 800, height: 600 })
    doc.pages[0].elements.push(createText({ text: 'hi' }), createShape({}))
    const parsed = parseOab(serializeDoc(doc))
    expect(parsed.name).toBe('My Poster')
    expect(parsed.width).toBe(800)
    expect(parsed.pages[0].elements).toHaveLength(2)
  })

  it.each([
    ['garbage', 'not json at all'],
    ['wrong schema', JSON.stringify({ schema: 2, name: 'x', width: 1, height: 1, pages: [] })],
    ['no pages', JSON.stringify({ schema: 1, name: 'x', width: 100, height: 100, pages: [] })],
    [
      'bad element type',
      JSON.stringify({
        schema: 1,
        name: 'x',
        width: 100,
        height: 100,
        pages: [
          {
            id: 'p',
            background: '#fff',
            elements: [{ type: 'video', x: 0, y: 0, width: 1, height: 1 }],
          },
        ],
      }),
    ],
  ])('rejects %s', (_label, text) => {
    expect(() => parseOab(text)).toThrow('Not a valid .oab design file')
  })
})

describe('safeFileName', () => {
  it('strips hostile characters and never returns empty', () => {
    expect(safeFileName('a/b\\c:d*e?f"g<h>i|j')).toBe('abcdefghij')
    expect(safeFileName('   ')).toBe('design')
  })
})

describe('parseOab drops unsafe or malformed new fields', () => {
  it('keeps good links, drops script links, bad kinds and heights', () => {
    const doc = createDocument({ width: 100, height: 100 })
    doc.pages[0].elements = [
      createText({ id: 'ok', link: { url: 'https://example.com' } }),
      createText({ id: 'bad', link: { url: 'javascript:alert(1)' } }),
      createText({ id: 'page', link: { page: doc.pages[0].id } }),
    ]
    const raw = JSON.parse(serializeDoc(doc))
    raw.kind = 'evil'
    raw.pages[0].height = 'tall'
    raw.pages[0].elements[1].animation = { effect: 'boom' }
    const out = parseOab(JSON.stringify(raw))
    const [ok, bad, page] = out.pages[0].elements
    expect(ok.link).toEqual({ url: 'https://example.com' })
    expect(bad.link).toBeUndefined()
    expect(bad.animation).toBeUndefined()
    expect(page.link).toEqual({ page: doc.pages[0].id })
    expect(out.kind).toBeUndefined()
    expect(out.pages[0].height).toBeUndefined()
  })
})
