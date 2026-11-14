// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { openDjvu } from '../src/index'
import { readIff } from '../src/iff'
import { decodeJb2 } from '../src/jb2'
import { compare, fixture, reference } from './helpers'

describe('JB2', () => {
  it('a JB2 mask decodes to the reference bitmap', () => {
    for (const name of ['mask', 'refine']) {
      const bytes = fixture(`${name}.djvu`)
      const sjbz = readIff(bytes).children!.find((c) => c.id === 'Sjbz')!
      const mask = decodeJb2(bytes, sjbz.start, sjbz.end)
      const ref = reference(`${name}.pbm`)
      expect([mask.width, mask.height]).toEqual([ref.width, ref.height])
      let diff = 0
      for (let i = 0; i < mask.bits.length; i++)
        if ((ref.rgba[i * 4] === 0 ? 1 : 0) !== mask.bits[i]) diff++
      expect(diff, name).toBe(0)
    }
  })

  it('a JB2 page uses a shared dictionary', () => {
    const doc = openDjvu(fixture('dict.djvu'))
    expect(doc.pageCount).toBe(2)
    for (const page of [0, 1])
      expect(compare(doc.render(page), reference(`dict-${page + 1}.pbm`)).max).toBe(0)
  })
})
