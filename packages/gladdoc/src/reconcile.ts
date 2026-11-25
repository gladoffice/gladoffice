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
  b.kind +
  '\u0001' +
  b.attrs.map(([k, v]) => k + '=' + v).join('\u0002') +
  '\u0001' +
  b.content.join('\u0003')
const words = (b: Blk) => new Set(b.content.join(' ').split(/\s+/).filter(Boolean))
/** how alike two blocks are, 0 to 1: shared words, or shared head and tail of the text */
function similarity(a: Blk, b: Blk): number {
  if (a.kind !== b.kind) return 0
  const x = words(a)
  const y = words(b)
  if (!x.size && !y.size) return 0.6
  let inter = 0
  for (const w of x) if (y.has(w)) inter++
  const s = a.content.join('\n')
  const t = b.content.join('\n')
  let pre = 0
  while (pre < s.length && pre < t.length && s[pre] === t[pre]) pre++
  let suf = 0
  while (
    suf < s.length - pre &&
    suf < t.length - pre &&
    s[s.length - 1 - suf] === t[t.length - 1 - suf]
  )
    suf++
  return Math.max(inter / (x.size + y.size - inter), (pre + suf) / Math.max(s.length, t.length, 1))
}

/** Give `next`'s blocks the ids of their partners in `prev` (in place). */
export function reconcile(next: Blk[], prev: Blk[]): void {
  const N = flat(next).filter((b) => !CONTAINERS.has(b.kind))
  const P = flat(prev).filter((b) => !CONTAINERS.has(b.kind))
  // a source id the previous version never had is a new id, not a new block (a save gave every
  // paragraph without a w14:paraId one): such a block is matched by its lines like the others
  const known = new Set(P.map((b) => b.id))
  for (const b of N) if (b.explicit && !known.has(b.id)) b.explicit = false
  const ns = N.map(sig)
  const ps = P.map(sig)
  // a block whose id came from the source (w14:paraId) is the same block as the one with that
  // id; the others are the same when their lines are
  const eq = (i: number, j: number) => (N[i]!.explicit ? N[i]!.id === P[j]!.id : ns[i] === ps[j])
  // common prefix and suffix, then the longest common subsequence of the middle
  let lo = 0
  while (lo < N.length && lo < P.length && eq(lo, lo)) lo++
  let hn = N.length
  let hp = P.length
  while (hn > lo && hp > lo && eq(hn - 1, hp - 1)) {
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
        dp[i]![j] = eq(lo + i, lo + j)
          ? dp[i + 1]![j + 1]! + 1
          : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!)
    let i = 0
    let j = 0
    while (i < n && j < m) {
      if (eq(lo + i, lo + j)) {
        pairs.push([lo + i, lo + j])
        i++
        j++
      } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) i++
      else j++
    }
  }
  for (let k = 0; k < N.length - hn; k++) pairs.push([hn + k, hp + k])
  pairs.sort((a, b) => a[0] - b[0])
  // in the gaps between those anchors: similar blocks, in order; a gap of one block on
  // each side is that block edited
  const matchedN = new Set(pairs.map((p) => p[0]))
  const matchedP = new Set(pairs.map((p) => p[1]))
  const anchors: [number, number][] = [[-1, -1], ...pairs, [N.length, P.length]]
  for (let a = 0; a < anchors.length - 1; a++) {
    const [n0, p0] = anchors[a]!
    const [n1, p1] = anchors[a + 1]!
    const free = (i: number) => !matchedN.has(i) && !N[i]!.explicit
    if (
      n1 - n0 === 2 &&
      p1 - p0 === 2 &&
      free(n0 + 1) &&
      !matchedP.has(p0 + 1) &&
      N[n0 + 1]!.kind === P[p0 + 1]!.kind
    ) {
      pairs.push([n0 + 1, p0 + 1])
      matchedN.add(n0 + 1)
      matchedP.add(p0 + 1)
      continue
    }
    let pj = p0 + 1
    for (let i = n0 + 1; i < n1; i++) {
      if (!free(i)) continue
      let best = -1
      let bestScore = 0.5
      for (let j = pj; j < p1; j++) {
        if (matchedP.has(j)) continue
        const sc = similarity(N[i]!, P[j]!)
        if (sc > bestScore) {
          bestScore = sc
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
    if (N[i]!.explicit) {
      carried.add(i)
      continue
    }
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
    if (carried.has(i) || b.explicit) return
    let id = b.id
    let k = 0
    while (used.has(id) || prevIds.has(id))
      id = ((Math.imul(parseInt(id, 16), 0x9e3779b1) + ++k) & 0x7fffffff)
        .toString(16)
        .padStart(8, '0')
    b.id = id
    used.add(id)
  })
}
