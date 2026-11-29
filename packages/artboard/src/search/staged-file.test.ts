// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { Stager, FIELDS, toIndexed } from './stage'
import { decodeCjk, decodeWords, encodeStaged, idsFingerprint } from './staged-file.mjs'

describe('category search files', () => {
  const ids = ['a', 'b']
  const header = { docs: 2, ids: idsFingerprint(ids), styles: ['watercolor'] }

  it('a prebuilt category file decodes to what the text stages', () => {
    const stager = new Stager()
    for (const [i, name] of ['Fête 茶茶 Fête', '海茶 fête'].entries()) {
      const doc = toIndexed({
        id: ids[i]!,
        name,
        category: 'card',
        tags: ['tea', name],
        palette: [],
        width: 1,
        height: 1,
      })
      stager.add(doc, i)
      stager.cjk(doc, i)
    }
    const words = stager.packWords()
    const cjk = stager.packCjk()
    expect(decodeWords(encodeStaged(words, header))).toEqual({ ...words, ...header })
    expect(decodeCjk(encodeStaged(cjk, { docs: 2 }))).toEqual({ ...cjk, docs: 2 })
    expect(idsFingerprint([...ids].reverse())).not.toBe(header.ids)
  })

  it('encodes and decodes words and CJK words, empty files and documents without words', () => {
    for (const docs of [0, 2]) {
      const empty = new Stager()
      const words = { ...empty.packWords(), lengths: new Int32Array(docs * FIELDS.length) }
      const meta = { ...header, docs }
      expect(decodeWords(encodeStaged(words, meta))).toEqual({ ...words, ...meta })
      expect(decodeCjk(encodeStaged(empty.packCjk(), { docs }))).toEqual({
        ...empty.packCjk(),
        docs,
      })
    }
    const cjk = {
      keys: Float64Array.of(2 ** 32 + 123),
      offsets: Int32Array.of(0, 9),
      postings: Int32Array.of(128, 0, 200, 128, 9, 1, 65_536, 9, 0x7fffffff),
    }
    expect(decodeCjk(encodeStaged(cjk, { docs: 65_537 }))).toEqual({ ...cjk, docs: 65_537 })
    expect(() => decodeCjk(encodeStaged(cjk, { docs: 65_536 }))).toThrow()
  })

  it('rejects another version, incomplete sections and trailing bytes', () => {
    const good = encodeStaged(new Stager().packWords(), { ...header, docs: 0 })
    const line = good.indexOf(10)
    const meta = JSON.parse(new TextDecoder().decode(good.subarray(0, line)))
    expect(() =>
      decodeWords(new TextEncoder().encode(JSON.stringify({ ...meta, v: 2 }) + '\n')),
    ).toThrow()
    expect(() =>
      decodeWords(
        new TextEncoder().encode(JSON.stringify({ ...meta, sizes: [...meta.sizes, 0] }) + '\n'),
      ),
    ).toThrow()
    expect(() => decodeWords(good.subarray(0, line))).toThrow()
    expect(() => decodeWords(Uint8Array.of(...good, 0))).toThrow()
    expect(() => decodeCjk(good)).toThrow()
    const cjk = encodeStaged(
      {
        keys: Float64Array.of(300),
        offsets: Int32Array.of(0, 3),
        postings: Int32Array.of(0, 0, 1),
      },
      { docs: 1 },
    )
    expect(() => decodeCjk(cjk.subarray(0, -1))).toThrow()
    cjk[cjk.length - 1] = 128
    expect(() => decodeCjk(cjk)).toThrow()
  })
})
