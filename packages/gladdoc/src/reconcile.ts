// SPDX-License-Identifier: Apache-2.0
// Carry block ids over from the previous version of a file: blocks that are the same (by
// exact lines, then by similarity, in order) keep their id, so a save changes only the lines
// that were edited.
import type { Blk } from './gdt'
import { CONTAINERS } from './gdt'

const flat = (bs: Blk[], out: Blk[] = []): Blk[] => {
  for (const b of bs) {
    out.push(b)
    flat(b.kids, out)
  }
  return out
}
const sig = (b: Blk) =>
  b.kind + '\u0001' + b.attrs.map(([k, v]) => k + '=' + v).join('\u0002') + '\u0001' + b.content.join('\u0003')
const words = (b: Blk) => new Set(b.content.join(' ').split(/\s+/).filter(Boolean))
function similarity(a: Blk, b: Blk): number {
  if (a.kind !== b.kind) return 0
  const x = words(a)
  const y = words(b)
  if (!x.size && !y.size) return 0.6
  let inter = 0
  for (const w of x) if (y.has(w)) inter++
  return inter / (x.size + y.size - inter)
}

/** Give `next`'s blocks the ids of their partners in `prev` (in place). */
export function reconcile(next: Blk[], prev: Blk[]): void {
  const N = flat(next).filter((b) => !b.explicit)
  const P = flat(prev).filter((b) => !CONTAINERS.has(b.kind))
  const ns = N.map(sig)
  const ps = P.map(sig)
  // common prefix and suffix, then the longest common subsequence of the middle
  let lo = 0
  while (lo < N.length && lo < P.length && ns[lo] === ps[lo]) lo++
  let hn = N.length
  let hp = P.length
  while (hn > lo && hp > lo && ns[hn - 1] === ps[hp - 1]) {
    hn--
    hp--
  }
  const pairs: [number, number][] = []
  for (let i = 0; i < lo; i++) pairs.push([i, i])
  const n = hn - lo
  const m = hp - lo
  if (n > 0 && m > 0 && n * m < 4e7) {
    const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1))
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        dp[i]![j] = ns[lo + i] === ps[lo + j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!)
    let i = 0
    let j = 0
    while (i < n && j < m) {
      if (ns[lo + i] === ps[lo + j]) {
        pairs.push([lo + i, lo + j])
        i++
        j++
      } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) i++
      else j++
    }
  }
  for (let k = 0; k < N.length - hn; k++) pairs.push([hn + k, hp + k])
  pairs.sort((a, b) => a[0] - b[0])
  // similar blocks in the gaps between those anchors, in order
  const matchedN = new Set(pairs.map((p) => p[0]))
  const matchedP = new Set(pairs.map((p) => p[1]))
  const anchors: [number, number][] = [[-1, -1], ...pairs, [N.length, P.length]]
  for (let a = 0; a < anchors.length - 1; a++) {
    const [n0, p0] = anchors[a]!
    const [n1, p1] = anchors[a + 1]!
    let pj = p0 + 1
    for (let i = n0 + 1; i < n1; i++) {
      if (matchedN.has(i)) continue
      let best = -1
      let bestScore = 0.5
      for (let j = pj; j < p1; j++) {
        if (matchedP.has(j)) continue
        const s = similarity(N[i]!, P[j]!)
        if (s > bestScore) {
          bestScore = s
          best = j
        }
      }
      if (best >= 0) {
        pairs.push([i, best])
        matchedP.add(best)
        matchedN.add(i)
        pj = best + 1
      }
    }
  }
  const used = new Set<string>()
  for (const b of flat(next)) if (b.explicit) used.add(b.id)
  const carried = new Set<number>()
  for (const [i, j] of pairs) {
    const id = P[j]!.id
    if (used.has(id)) continue
    N[i]!.id = id
    used.add(id)
    carried.add(i)
  }
  // a block without a partner keeps its derived id unless it clashes with one carried over
  // or with an id of the previous version that no block took (it may come back on merge)
  const prevIds = new Set(P.map((b) => b.id))
  N.forEach((b, i) => {
    if (carried.has(i)) return
    let id = b.id
    let k = 0
    while (used.has(id) || prevIds.has(id))
      id = ((Math.imul(parseInt(id, 16), 0x9e3779b1) + ++k) & 0x7fffffff).toString(16).padStart(8, '0')
    b.id = id
    used.add(id)
  })
}
