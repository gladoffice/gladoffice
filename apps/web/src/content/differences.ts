// SPDX-License-Identifier: Apache-2.0
// What differs between two texts as they look (docs/spec/site-content.md, 1, Questions).
import { lcs } from '@gladoffice/platform/lcs'
import type { JSONContent } from '@tiptap/core'

/** a block's text; what is no text counts as one character, as in the editor */
const textOf = (block: JSONContent | undefined): string =>
  (block?.content ?? [])
    .map((each) => each.text ?? (each.content ? textOf(each) : '\ufffc'))
    .join('')

/** for each block of `own` the parts of its text that are not in `other`, none where it is the same */
export function differencesOf(own: JSONContent, other: JSONContent): [number, number][][] {
  const [mine, theirs] = [own, other].map(({ content = [] }) =>
    content.map((each) => JSON.stringify(each)),
  ) as [string[], string[]]
  const pairs = lcs(mine, theirs)
  const out: [number, number][][] = mine.map(() => [])
  let [a, b] = [0, 0]
  for (const [i, k] of [...pairs, [mine.length, theirs.length] as const]) {
    // between two equal blocks the changed ones stand in the same order
    for (let n = 0; a + n < i; n++) {
      const text = textOf(own.content![a + n])
      const before = b + n < k ? textOf(other.content![b + n]) : ''
      const parts = changedWords(text, before)
      // the same words, but bold, or a link to elsewhere
      out[a + n] = parts.length ? parts : [[0, Math.max(text.length, 1)]]
    }
    ;[a, b] = [i + 1, k + 1]
  }
  return out
}

function changedWords(text: string, other: string): [number, number][] {
  const split = (from: string) => from.split(/(\s+)/)
  const words = split(text)
  const kept = new Set(lcs(words, split(other)).map(([i]) => i))
  const parts: [number, number][] = []
  let at = 0
  words.forEach((word, i) => {
    const last = parts.at(-1)
    if (!kept.has(i) && word)
      if (last?.[1] === at) last[1] += word.length
      else parts.push([at, at + word.length])
    at += word.length
  })
  return parts
}
