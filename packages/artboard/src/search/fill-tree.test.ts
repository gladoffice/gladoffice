// SPDX-License-Identifier: Apache-2.0
import MiniSearch from 'minisearch'
import { describe, expect, it } from 'vitest'
import { treeFiller } from './fill-tree'

type Node = Map<string, unknown>

/** a fresh MiniSearch radix tree and its root */
const searchableMap = () => {
  const index = (
    new MiniSearch({ fields: ['x'] }) as unknown as { _index: { constructor: unknown } }
  )._index
  return new (
    index.constructor as new () => {
      _tree: Node
      set: (word: string, value: unknown) => void
    }
  )()
}

/** the tree as nested arrays, in its maps' order */
const shape = (node: Node): unknown[] =>
  [...node].map(([edge, child]) => [edge, edge === '' ? child : shape(child as Node)])

/** words with shared prefixes, wide nodes, words that are prefixes of others, CJK and astral characters */
function words(count: number, seed: number) {
  let state = seed
  const random = () => (state = (state * 1103515245 + 12345) % 2 ** 31) / 2 ** 31
  const alphabet = 'abcdeéfghijklmnopqrstuvwxyzабвгд生日派对\u0080\u0081\u0090😀'
  const out: string[] = []
  for (let i = 0; i < count; i++) {
    const from = out.length && random() < 0.4 ? out[Math.floor(random() * out.length)]! : ''
    let word = from.slice(0, Math.floor(random() * (from.length + 1)))
    for (let n = 1 + Math.floor(random() * 6); n > 0; n--)
      word += alphabet[Math.floor(random() * alphabet.length)]
    out.push(word)
  }
  return out
}

describe('treeFiller', () => {
  it('fills the tree as SearchableMap.set does, child order included', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const list = words(4000, seed)
      list.push('', list[3]!, list[10]!.slice(0, 1))
      const expected = searchableMap()
      list.forEach((word, i) => expected.set(word, i))
      const actual = searchableMap()
      const set = treeFiller(actual._tree)
      list.forEach((word, i) => set(word, i))
      expect(shape(actual._tree)).toEqual(shape(expected._tree))
    }
  })
})
