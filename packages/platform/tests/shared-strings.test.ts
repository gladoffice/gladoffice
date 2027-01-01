// SPDX-License-Identifier: Apache-2.0
// Long strings in a worker's messages (docs/spec/quality.md, Media in memory).
import { expect, it } from 'vitest'
import { packStrings, unpackStrings } from '../src/shared-strings'

const PICTURE = `data:image/png;base64,${'A'.repeat(4000)}`

it('a long string used in many places crosses to a worker once, and every place has it back', () => {
  const doc = { pages: [{ src: PICTURE, name: 'one' }, { src: PICTURE }, { list: [PICTURE] }] }
  const sent = structuredClone(packStrings(doc)) as unknown as {
    pages: [{ src: object }, { src: object }, { list: object[] }]
  }
  expect(typeof sent.pages[0].src).toBe('object')
  expect(sent.pages[1].src).toBe(sent.pages[0].src)
  expect(sent.pages[2].list[0]).toBe(sent.pages[0].src)
  expect(unpackStrings(sent)).toEqual(doc)
  expect(doc.pages[0]!.src).toBe(PICTURE)
})

it('bytes, maps, shared objects and odd keys cross as they are', () => {
  const shared = { src: PICTURE }
  const value = {
    bytes: new Uint8Array([1, 2]),
    copied: new Map([['a', 'b']]),
    first: shared,
    again: shared,
    none: undefined,
    nil: null,
    odd: JSON.parse(`{"__proto__": {"src": "${PICTURE}"}}`) as object,
  }
  const got = unpackStrings(structuredClone(packStrings(value)))
  expect(got).toEqual(value)
  expect(got.again).toBe(got.first)
  expect(Object.keys(got.odd)).toEqual(['__proto__'])
  expect(packStrings(value).bytes).toBe(value.bytes)
})
