// SPDX-License-Identifier: Apache-2.0
// Saving onto the original: what counts as unchanged (docs/spec/quality.md, Media in memory).
import { describe, expect, it } from 'vitest'
import { canonical, same } from '../src/save-compare'

describe('same', () => {
  it('a deck whose pictures as JSON are longer than a string can be still compares', () => {
    const src = `data:image/png;base64,${'A'.repeat(16 * 1024 * 1024)}`
    const deck = (x: number) => Array.from({ length: 40 }, () => ({ type: 'image', src, x }))
    expect(same(deck(1), deck(1))).toBe(true)
    expect(same(deck(1), deck(2))).toBe(false)
  })

  it('says what the sorted JSON of both says', () => {
    const text = { type: 'text', text: 'a', height: 10 }
    const values: unknown[] = [
      undefined,
      null,
      0,
      -0,
      NaN,
      Infinity,
      1,
      '1',
      '',
      'null',
      true,
      false,
      [],
      {},
      [undefined],
      [null],
      [1, 2],
      [2, 1],
      // a resized chart leaves holes in its bars' colours
      Object.assign([], { 1: 2 }),
      [null, 2],
      [undefined, 2],
      Object.assign([], { length: 2 }),
      { a: 1, b: 2 },
      { b: 2, a: 1 },
      { a: 1, b: undefined },
      { a: 1 },
      { a: undefined },
      { b: 1 },
      { a: null },
      { a: NaN },
      { 0: 1 },
      [1],
      { custom: ['x'], a: 1 },
      text,
      { ...text, height: 20 },
      { ...text, height: 20, autoHeight: false },
      { ...text, autoHeight: false },
      { posterOf: 'x', poster: 'y', a: 1 },
      { poster: 'y', a: 1 },
      { deep: [{ naturalAspect: 2, x: 1 }] },
      { deep: [{ x: 1 }] },
    ]
    for (const a of values)
      for (const b of values)
        expect([a, b, same(a, b)]).toEqual([a, b, canonical(a) === canonical(b)])
  })
})
