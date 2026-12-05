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

interface JoinedPart extends Part {
  /** per word: 1 while its documents are not yet in document order */
  unsorted?: Uint8Array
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
 */
export class Joined {
  private readonly parts: JoinedPart[] = []
  readonly words = new Map<string, Occurrences>()
  /** different words of each document's fields, `FIELDS.length` per document */
  readonly lengths: Int32Array
  /** documents whose words are in */
  docs = 0
  /** CJK words by their number (`cjkPairKey`) */
  readonly cjk = new Map<number, Occurrences>()
  /** a CJK character → the bigrams it starts */
  readonly bigrams = new Map<number, number[]>()
  private readonly cjkWaiting: [StagedCjk, boolean][] = []

  constructor(count: number) {
    this.lengths = new Int32Array(count * FIELDS.length)
  }

  /**
   * `outOfOrder`: the part's documents are numbered in another order than its file's, so a
   * word's entries may be out of document order. They are sorted when the word is read
   * (`data`), not here: a search reads a few of the catalogue's words.
   */
  private join<K>(
    lists: Map<K, Occurrences>,
    keys: ArrayLike<K>,
    part: Part,
    outOfOrder: boolean,
    added?: (key: K) => void,
  ) {
    const { postings, offsets } = part
    const unsorted = outOfOrder ? new Uint8Array(keys.length) : undefined
    const p = this.parts.push({ postings, offsets, unsorted }) - 1
    for (let k = 0; k < keys.length; k++) {
      let doc = postings[offsets[k]!]!
      if (unsorted)
        for (let i = offsets[k]! + 3, end = offsets[k + 1]!; i < end; i += 3) {
          const next = postings[i]!
          if (next < postings[i - 3]!) unsorted[k] = 1
          if (next < doc) doc = next
        }
      const first = doc * FIRST_SPAN + k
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

  /**
   * a part's words without CJK, its documents' numbers in `numbers` (`outOfOrder`: not
   * ascending, see `join`)
   */
  addWords(part: StagedWords, numbers: number[], outOfOrder = false) {
    const fields = FIELDS.length
    for (let i = 0; i < numbers.length; i++)
      for (let field = 0; field < fields; field++)
        this.lengths[numbers[i]! * fields + field] = part.lengths[i * fields + field]!
    this.docs += numbers.length
    this.join(this.words, part.keys ? part.keys.split('\n') : [], part, outOfOrder)
  }

  /** a part's CJK words, kept until `joinCjk` */
  addCjk(part: StagedCjk, outOfOrder = false) {
    this.cjkWaiting.push([part, outOfOrder])
  }

  /** joins the CJK words kept so far, a part a step */
  *joinCjk(): Generator<void, void> {
    for (let next = this.cjkWaiting.shift(); next; next = this.cjkWaiting.shift()) {
      const [part, outOfOrder] = next
      this.join(this.cjk, part.keys, part, outOfOrder, (key) => {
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
  ordered(): [string, Occurrences][] {
    const docs = this.lengths.length / FIELDS.length
    const ends = new Int32Array(docs + 1)
    for (const { first } of this.words.values()) ends[Math.floor(first / FIRST_SPAN) + 1]++
    for (let doc = 0; doc < docs; doc++) ends[doc + 1]! += ends[doc]!
    const next = ends.slice(0, docs)
    const out = new Array<[string, Occurrences]>(this.words.size)
    for (const entry of this.words) out[next[Math.floor(entry[1].first / FIRST_SPAN)]!++] = entry
    for (let doc = 0; doc < docs; doc++) {
      const start = ends[doc]!,
        end = ends[doc + 1]!
      if (end - start < 2) continue
      const words = out.slice(start, end).sort((a, b) => a[1].first - b[1].first)
      for (let i = 0; i < words.length; i++) out[start + i] = words[i]!
    }
    return out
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
    refs.forEach((ref, r) => {
      const { unsorted } = lists[r]!
      const k = ref % KEY_SPAN
      if (unsorted?.[k]) {
        sortDocuments(lists[r]!, k)
        unsorted[k] = 0
      }
    })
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
