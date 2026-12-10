// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { Joined, sortDocuments, type TermData } from './joined'
import { Stager, toIndexed, type StagedWords } from '@gladoffice/artboard/search/stage-core.mjs'
import type { TemplateMeta } from '../types'

const metas = [
  ['a', 'Birthday Party', ['birthday', 'party'], '生日派对'],
  ['b', 'Bird Watching', ['birds', 'nature'], '观鸟'],
  ['c', 'Birthdays at Sea', ['birthday', 'sea'], '海上生日'],
  ['d', 'Party Night', ['party', 'night', 'b'], '派对之夜'],
].map(([id, name, tags, zh]) => ({
  id,
  name,
  category: 'poster',
  tags,
  width: 1,
  height: 1,
  palette: [],
  i18n: { zh: { name: zh } },
})) as never as TemplateMeta[]

/** the documents of `numbers` staged in one part, numbered from 0 as in a category's file */
const staged = (numbers: number[]) => {
  const stager = new Stager()
  numbers.forEach((n, j) => {
    stager.add(toIndexed(metas[n]!), j)
    stager.cjk(toIndexed(metas[n]!), j)
  })
  return { numbers, words: stager.packWords(), cjk: stager.packCjk() }
}

/** a word's data from one part's lists, as MiniSearch holds it */
const dataOf = ({ keys, postings, offsets }: StagedWords, word: string): TermData => {
  const k = keys.split('\n').indexOf(word)
  const data: TermData = new Map()
  for (let i = offsets[k]!; i < offsets[k + 1]!; i += 3) {
    if (!data.has(postings[i + 1]!)) data.set(postings[i + 1]!, new Map())
    data.get(postings[i + 1]!)!.set(postings[i]!, postings[i + 2]!)
  }
  return data
}

// docs/spec/editors/design.md, Templates › search index: a category at a time
describe('Joined', () => {
  const single = staged([0, 1, 2, 3])
  // two parts that interleave, the later documents' part first: 1 and 3, then 0 and 2
  // (joining renumbers a part's postings: each test stages its own)
  const parts = () => [staged([1, 3]), staged([0, 2])]

  it('joins parts in any order as one pass in document order would stage them', () => {
    const joined = new Joined(metas.length)
    for (const { words, numbers } of parts()) joined.addWords(words, numbers)
    expect(joined.ordered().map(([word]) => word)).toEqual(single.words.keys.split('\n'))
    for (const [word, n] of joined.ordered())
      expect(joined.data(n), word).toEqual(dataOf(single.words, word))
    expect([...joined.lengths]).toEqual([...single.words.lengths])
    expect(joined.docs).toBe(4)
  })

  it("sorts a word's documents only when it is read", () => {
    // a file in another order than the scope's: its document j is the scope's document order[j]
    const order = [2, 0, 3, 1]
    const stager = new Stager()
    order.forEach((n, j) => stager.add(toIndexed(metas[n]!), j))
    const file = stager.packWords()
    // what the search did before: every word renumbered and sorted on arrival
    const sorted = { ...file, postings: Int32Array.from(file.postings) }
    for (let i = 0; i < sorted.postings.length; i += 3)
      sorted.postings[i] = order[sorted.postings[i]!]!
    const before = Int32Array.from(sorted.postings)
    const words = file.keys.split('\n')
    expect(words.map((_, k) => sortDocuments(sorted, k))).toContain(true)
    const eager = new Joined(metas.length)
    eager.addWords(sorted, [0, 1, 2, 3])

    const joined = new Joined(metas.length)
    joined.addWords(file, order)
    // nothing is sorted on arrival: a first search reads a few of the catalogue's words
    expect([...file.postings]).toEqual([...before])
    expect(joined.ordered().map(([word]) => word)).toEqual(eager.ordered().map(([word]) => word))
    const [word, n] = joined.ordered().find(([word]) => word === 'birthday')!
    expect(joined.data(n), word).toEqual(dataOf(single.words, word))
    expect([...file.postings]).not.toEqual([...before])
    for (const [word, n] of eager.ordered())
      expect(joined.data(joined.words.get(word)!), word).toEqual(eager.data(n))
    expect([...joined.lengths]).toEqual([...single.words.lengths])
  })

  it("renumbers a part's documents as it joins them", () => {
    // a file in another order than the scope's: its document j is the scope's document order[j]
    const order = [2, 0, 3, 1]
    const stager = new Stager()
    order.forEach((n, j) => stager.add(toIndexed(metas[n]!), j))
    const joined = new Joined(metas.length)
    joined.addWords(stager.packWords(), order)
    for (const word of single.words.keys.split('\n'))
      expect(joined.data(joined.words.get(word)!), word).toEqual(dataOf(single.words, word))
    expect([...joined.lengths]).toEqual([...single.words.lengths])
  })

  it('orders the words by their first document, then by their place in its category', () => {
    // three categories in an interleaved scope order, joined in any order
    const scope = Array.from({ length: 24 }, (_, i) => (i * 7) % 24)
    const many = scope.map((n) => ({
      ...metas[n % 4]!,
      id: `t${n}`,
      name: `w${n % 5} w${n % 3} w${n}`,
    }))
    const joined = new Joined(many.length)
    for (const part of [1, 2, 0]) {
      const stager = new Stager()
      const numbers = scope.filter((n) => n % 3 === part)
      numbers.forEach((n, j) => stager.add(toIndexed(many[n]!), j))
      joined.addWords(stager.packWords(), numbers)
    }
    const expected = [...joined.words].sort((a, b) => joined.first[a[1]]! - joined.first[b[1]]!)
    expect(joined.ordered()).toEqual(expected)
  })

  it('keeps the CJK words until they are asked for', () => {
    const joined = new Joined(metas.length)
    for (const { cjk, numbers } of parts()) joined.addCjk(cjk, numbers)
    expect(joined.cjk.size).toBe(0)
    for (const step of joined.joinCjk()) void step
    expect([...joined.cjk.keys()].sort()).toEqual([...single.cjk.keys].sort())
    // a character's bigrams: the character for birth starts the word for birthday
    const birth = '生'.charCodeAt(0)
    expect(joined.bigrams.get(birth)).toEqual([0x10000 * (birth + 1) + '日'.charCodeAt(0)])
  })
})
