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

/**
 * A word's tree position (`FIRST_SPAN`) and a reference to each part that contains
 * it (`KEY_SPAN`), in arrival order.
 */
export interface Occurrences {
  first: number
  at: number | number[]
}

interface Part {
  postings: Int32Array
  offsets: Int32Array
}

/**
 * Collects each document's field lengths and each word's posting lists. The first
 * document in scope order determines where a word enters the tree. Words first found
 * in the same document keep their category's key order, which a prebuilt file takes
 * from the original catalogue. CJK lists are joined when a query needs them.
 */
export class Joined {
  private readonly parts: Part[] = []
  readonly words = new Map<string, Occurrences>()
  /** different words of each document's fields, `FIELDS.length` per document */
  readonly lengths: Int32Array
  /** documents whose words are in */
  docs = 0
  /** CJK words by their number (`cjkPairKey`) */
  readonly cjk = new Map<number, Occurrences>()
  /** a CJK character → the bigrams it starts */
  readonly bigrams = new Map<number, number[]>()
  private readonly cjkWaiting: StagedCjk[] = []

  constructor(count: number) {
    this.lengths = new Int32Array(count * FIELDS.length)
  }

  private join<K>(
    lists: Map<K, Occurrences>,
    keys: ArrayLike<K>,
    part: Part,
    added?: (key: K) => void,
  ) {
    const p = this.parts.push(part) - 1
    const { postings, offsets } = part
    for (let k = 0; k < keys.length; k++) {
      const first = postings[offsets[k]!]! * FIRST_SPAN + k
      const at = p * KEY_SPAN + k
      const word = lists.get(keys[k]!)
      if (!word) {
        lists.set(keys[k]!, { first, at })
        added?.(keys[k]!)
      } else {
        if (typeof word.at === 'number') word.at = [word.at, at]
        else word.at.push(at)
        if (first < word.first) word.first = first
      }
    }
  }

  /** a part's words without CJK, its documents' numbers in `numbers` */
  addWords(part: StagedWords, numbers: number[]) {
    const fields = FIELDS.length
    for (let i = 0; i < numbers.length; i++)
      for (let field = 0; field < fields; field++)
        this.lengths[numbers[i]! * fields + field] = part.lengths[i * fields + field]!
    this.docs += numbers.length
    this.join(this.words, part.keys ? part.keys.split('\n') : [], part)
  }

  /** a part's CJK words, kept until `joinCjk` */
  addCjk(part: StagedCjk) {
    this.cjkWaiting.push(part)
  }

  /** joins the CJK words kept so far, a part a step */
  *joinCjk(): Generator<void, void> {
    for (let part = this.cjkWaiting.shift(); part; part = this.cjkWaiting.shift()) {
      this.join(this.cjk, part.keys, part, (key) => {
        if (key < 0x10000) return
        const first = Math.floor(key / 0x10000) - 1
        const starts = this.bigrams.get(first)
        if (starts) starts.push(key)
        else this.bigrams.set(first, [key])
      })
      yield
    }
  }

  /** Tree insertion order, independent of which category arrived first. */
  ordered(): [string, Occurrences][] {
    return [...this.words].sort((a, b) => a[1].first - b[1].first)
  }

  /**
   * The data MiniSearch would hold for a word: fields and documents in the same order. A
   * part's entries (document, field, count) are in document order and a document's are all
   * in one part: the parts' entries merged in document order.
   */
  data({ at }: Occurrences): TermData {
    const data: TermData = new Map()
    const refs = typeof at === 'number' ? [at] : at
    const lists = refs.map((ref) => this.parts[Math.floor(ref / KEY_SPAN)]!)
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
