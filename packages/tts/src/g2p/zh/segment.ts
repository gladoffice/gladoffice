// SPDX-License-Identifier: Apache-2.0
/**
 * Word segmentation with part-of-speech tags: the maximum-probability path over the DAG of
 * the dictionary's words, as jieba's default mode without HMM (jieba.posseg.lcut(text,
 * HMM=False) and jieba.cut_for_search(text, HMM=False); algorithm after jieba, MIT).
 */
import type { ZhData } from './data'

interface Tagged {
  word: string
  tag: string
}

/** jieba's blocks of text that go through the DAG (posseg: re_han_internal) */
const HAN_INTERNAL = /([一-鿕a-zA-Z0-9+#&._]+)/
/** jieba.cut's blocks (re_han_default) */
const HAN_DEFAULT = /([一-鿕a-zA-Z0-9+#&._%-]+)/
const SKIP = /(\r\n|\s)/
const ALNUM_ONE = /^[a-zA-Z0-9]$/
const ALNUM = /[a-zA-Z0-9]/
const NUM = /^[.0-9]/

/** the words of the best path through `sentence`, in order */
function route(sentence: string, data: ZhData): string[] {
  const n = sentence.length
  const dag: number[][] = []
  for (let k = 0; k < n; k++) {
    const ends: number[] = []
    let i = k
    let frag = sentence[k] ?? ''
    while (i < n && data.freq.has(frag)) {
      if (data.freq.get(frag)) ends.push(i)
      i++
      frag = sentence.slice(k, i + 1)
    }
    dag.push(ends.length ? ends : [k])
  }
  const best: { score: number; end: number }[] = new Array(n + 1)
  best[n] = { score: 0, end: 0 }
  for (let idx = n - 1; idx >= 0; idx--) {
    let top: { score: number; end: number } | undefined
    for (const x of dag[idx] ?? []) {
      const score =
        Math.log(data.freq.get(sentence.slice(idx, x + 1)) || 1) -
        data.logTotal +
        (best[x + 1]?.score ?? 0)
      // Python's max over (score, x) tuples: ties go to the larger x
      if (!top || score > top.score || (score === top.score && x > top.end)) top = { score, end: x }
    }
    best[idx] = top ?? { score: 0, end: idx }
  }
  const words: string[] = []
  for (let x = 0; x < n;) {
    const y = (best[x]?.end ?? x) + 1
    words.push(sentence.slice(x, y))
    x = y
  }
  return words
}

/** jieba's __cut_DAG_NO_HMM: single letters and digits are joined into one run */
function* cutBlock(block: string, data: ZhData, tagged: boolean): Generator<Tagged> {
  let buf = ''
  for (const word of route(block, data)) {
    if (ALNUM_ONE.test(word)) {
      buf += word
      continue
    }
    if (buf) yield { word: buf, tag: 'eng' }
    buf = ''
    yield { word, tag: tagged ? (data.tags.get(word) ?? 'x') : '' }
  }
  if (buf) yield { word: buf, tag: 'eng' }
}

/** jieba.posseg.lcut(text, HMM=False) */
export function posCut(text: string, data: ZhData): Tagged[] {
  const out: Tagged[] = []
  for (const block of text.split(HAN_INTERNAL)) {
    if (!block) continue
    if (HAN_INTERNAL.test(block) && block.match(HAN_INTERNAL)?.[0] === block) {
      out.push(...cutBlock(block, data, true))
      continue
    }
    for (const piece of block.split(SKIP)) {
      if (!piece) continue
      if (SKIP.test(piece) && piece.match(SKIP)?.[0] === piece) {
        out.push({ word: piece, tag: 'x' })
        continue
      }
      const eng = ALNUM.test(piece[0] ?? '')
      for (const ch of piece) out.push({ word: ch, tag: NUM.test(ch) ? 'm' : eng ? 'eng' : 'x' })
    }
  }
  return out
}

/** jieba.lcut(text, HMM=False) */
function cut(text: string, data: ZhData): string[] {
  const out: string[] = []
  for (const block of text.split(HAN_DEFAULT)) {
    if (!block) continue
    if (block.match(HAN_DEFAULT)?.[0] === block) {
      for (const t of cutBlock(block, data, false)) out.push(t.word)
      continue
    }
    for (const piece of block.split(SKIP)) {
      if (!piece) continue
      if (piece.match(SKIP)?.[0] === piece) out.push(piece)
      else out.push(...piece)
    }
  }
  return out
}

/** jieba.lcut_for_search(text, HMM=False): each word, preceded by its known 2- and 3-grams */
export function cutForSearch(text: string, data: ZhData): string[] {
  const out: string[] = []
  for (const w of cut(text, data)) {
    if (w.length > 2)
      for (let i = 0; i < w.length - 1; i++)
        if (data.freq.get(w.slice(i, i + 2))) out.push(w.slice(i, i + 2))
    if (w.length > 3)
      for (let i = 0; i < w.length - 2; i++)
        if (data.freq.get(w.slice(i, i + 3))) out.push(w.slice(i, i + 3))
    out.push(w)
  }
  return out
}
