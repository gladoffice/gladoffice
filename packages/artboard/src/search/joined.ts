// SPDX-License-Identifier: Apache-2.0
/**
 * Joins prebuilt and text-staged category indexes as they arrive. Postings stay in
 * their category until a search reads the word (docs/spec/editors/design.md, Templates).
 */
import { FIELDS, type StagedCjk, type StagedWords } from './stage'

/** a word's documents by field: field number → document number → occurrences */
export type TermData = Map<number, Map<number, number>>

/** where a word first occurs: its document times this, plus its place among the part's keys */
const FIRST_SPAN = 2 ** 24
/** a reference to a word in a part: the part's number times this, plus the word's place */
const KEY_SPAN = 2 ** 21

interface Part {
  postings: Int32Array
  offsets: Int32Array
}

/**
 * Puts word `k`'s entries (document, field, count) in document order, keeping the order of a
 * document's fields; true when they were out of order.
 */
export function sortDocuments({ postings, offsets }: Part, k: number): boolean {
  const start = offsets[k]!,
    end = offsets[k + 1]!
  let i = start + 3
  while (i < end && postings[i]! >= postings[i - 3]!) i += 3
  if (i >= end) return false
  const before = postings.slice(start, end)
  const order = Int32Array.from({ length: before.length / 3 }, (_, j) => j * 3)
  // stable: a document's fields stay in their order
  order.sort((a, b) => before[a]! - before[b]! || a - b)
  let at = start
  for (const j of order) {
    postings[at++] = before[j]!
    postings[at++] = before[j + 1]!
    postings[at++] = before[j + 2]!
  }
  return true
}

/**
 * Collects each document's field lengths and each word's posting lists. The first
 * document in scope order determines where a word enters the tree. Words first found
 * in the same document keep their category's key order, which a prebuilt file takes
 * from the original catalogue. CJK lists are joined when a query needs them.
 *
 * A word is a number (design.md, Templates › search index › On a slow CPU): `words` and
 * `cjk` map to it, and `first` and `refs` hold, for each number, its tree position
 * (`FIRST_SPAN`) and a reference to each part that contains it (`KEY_SPAN`), in arrival order.
 */
export class Joined {
  private readonly parts: Part[] = []
  readonly words = new Map<string, number>()
  readonly first: number[] = []
  private readonly refs: (number | number[])[] = []
  /** different words of each document's fields, `FIELDS.length` per document */
  readonly lengths: Int32Array
  /** documents whose words are in */
  docs = 0
  /** CJK words by their key (`cjkPairKey`) */
  readonly cjk = new Map<number, number>()
  /** a CJK character → the bigrams it starts */
  readonly bigrams = new Map<number, number[]>()
  private readonly cjkWaiting: [StagedCjk, number[]][] = []

  constructor(count: number) {
    this.lengths = new Int32Array(count * FIELDS.length)
  }

  /**
   * Renumbers the part's postings from its own documents to the scope's (`numbers`) while
   * finding each word's first document, one pass. A word's entries may then be out of
   * document order; they are sorted when the word is read (`data`): a search reads a few of
   * the catalogue's words.
   */
  private join<K>(
    lists: Map<K, number>,
    keys: ArrayLike<K>,
    part: Part,
    numbers: number[],
    added?: (key: K) => void,
  ) {
    const { postings, offsets } = part
    const p = this.parts.push(part) - 1
    for (let k = 0; k < keys.length; k++) {
      let doc = FIRST_SPAN
      for (let i = offsets[k]!, end = offsets[k + 1]!; i < end; i += 3) {
        const n = numbers[postings[i]!]!
        postings[i] = n
        if (n < doc) doc = n
      }
      const first = doc * FIRST_SPAN + k
      const at = p * KEY_SPAN + k
      const word = lists.get(keys[k]!)
      if (word === undefined) {
        lists.set(keys[k]!, this.first.push(first) - 1)
        this.refs.push(at)
        added?.(keys[k]!)
      } else {
        const refs = this.refs[word]!
        if (typeof refs === 'number') this.refs[word] = [refs, at]
        else refs.push(at)
        if (first < this.first[word]!) this.first[word] = first
      }
    }
  }

  /** a part's words without CJK, its own document `i` the scope's `numbers[i]` */
  addWords(part: StagedWords, numbers: number[]) {
    const fields = FIELDS.length
    for (let i = 0; i < numbers.length; i++)
      for (let field = 0; field < fields; field++)
        this.lengths[numbers[i]! * fields + field] = part.lengths[i * fields + field]!
    this.docs += numbers.length
    this.join(this.words, part.keys ? part.keys.split('\n') : [], part, numbers)
  }

  /** a part's CJK words, numbered as in `addWords`, kept until `joinCjk` */
  addCjk(part: StagedCjk, numbers: number[]) {
    this.cjkWaiting.push([part, numbers])
  }

  /** joins the CJK words kept so far, a part a step */
  *joinCjk(): Generator<void, void> {
    for (let next = this.cjkWaiting.shift(); next; next = this.cjkWaiting.shift()) {
      const [part, numbers] = next
      this.join(this.cjk, part.keys, part, numbers, (key) => {
        if (key < 0x10000) return
        const first = Math.floor(key / 0x10000) - 1
        const starts = this.bigrams.get(first)
        if (starts) starts.push(key)
        else this.bigrams.set(first, [key])
      })
      yield
    }
  }

  /**
   * Tree insertion order, independent of which category arrived first: by `first`, the
   * words put in their first documents' order (a counting sort), then each document's words
   * by their place among its category's keys.
   */
  ordered(): [string, number][] {
    const docs = this.lengths.length / FIELDS.length
    const first = this.first
    const ends = new Int32Array(docs + 1)
    for (const word of this.words.values()) ends[Math.floor(first[word]! / FIRST_SPAN) + 1]++
    for (let doc = 0; doc < docs; doc++) ends[doc + 1]! += ends[doc]!
    const next = ends.slice(0, docs)
    const out = new Array<[string, number]>(this.words.size)
    for (const entry of this.words) out[next[Math.floor(first[entry[1]]! / FIRST_SPAN)]!++] = entry
    for (let doc = 0; doc < docs; doc++) {
      const start = ends[doc]!,
        end = ends[doc + 1]!
      if (end - start < 2) continue
      const words = out.slice(start, end).sort((a, b) => first[a[1]]! - first[b[1]]!)
      for (let i = 0; i < words.length; i++) out[start + i] = words[i]!
    }
    return out
  }

  /**
   * The data MiniSearch would hold for word `word`: fields and documents in the same order.
   * Once sorted, a part's entries (document, field, count) are in document order and a
   * document's are all in one part: the parts' entries merged in document order.
   */
  data(word: number): TermData {
    const data: TermData = new Map()
    const at = this.refs[word]!
    const refs = typeof at === 'number' ? [at] : at
    const lists = refs.map((ref) => this.parts[Math.floor(ref / KEY_SPAN)]!)
    refs.forEach((ref, r) => sortDocuments(lists[r]!, ref % KEY_SPAN))
    const next = refs.map((ref, r) => lists[r]!.offsets[ref % KEY_SPAN]!)
    const end = refs.map((ref, r) => lists[r]!.offsets[(ref % KEY_SPAN) + 1]!)
    for (;;) {
      let pick = -1
      for (let r = 0; r < refs.length; r++)
        if (
          next[r]! < end[r]! &&
          (pick < 0 || lists[r]!.postings[next[r]!]! < lists[pick]!.postings[next[pick]!]!)
        )
          pick = r
      if (pick < 0) return data
      const list = lists[pick]!.postings
      let i = next[pick]!
      for (const doc = list[i]; i < end[pick]! && list[i] === doc; i += 3) {
        let docs = data.get(list[i + 1]!)
        if (!docs) data.set(list[i + 1]!, (docs = new Map()))
        docs.set(list[i]!, list[i + 2]!)
      }
      next[pick] = i
    }
  }
}
