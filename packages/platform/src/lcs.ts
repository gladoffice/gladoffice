// SPDX-License-Identifier: Apache-2.0
/**
 * The matched index pairs of a longest common subsequence (Myers' O(ND) on the part between the
 * common prefix and suffix; past a budget of differences the middle is left unmatched).
 */
export function lcs(a: string[], b: string[], budget = 4000): [number, number][] {
  let s = 0
  while (s < a.length && s < b.length && a[s] === b[s]) s++
  let ea = a.length
  let eb = b.length
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) {
    ea--
    eb--
  }
  const out: [number, number][] = []
  for (let k = 0; k < s; k++) out.push([k, k])
  // a loop, not push(...): the middle can match more rows than a call takes arguments
  for (const pair of myers(a, b, s, ea, s, eb, budget)) out.push(pair)
  for (let k = 0; ea + k < a.length; k++) out.push([ea + k, eb + k])
  return out
}

function myers(
  a: string[],
  b: string[],
  a0: number,
  a1: number,
  b0: number,
  b1: number,
  budget: number,
): [number, number][] {
  const n = a1 - a0
  const m = b1 - b0
  if (!n || !m) return []
  const max = Math.min(n + m, budget)
  const off = max + 1
  const v = new Int32Array(2 * max + 3)
  const trace: Int32Array[] = []
  for (let d = 0; d <= max; d++) {
    trace.push(v.slice())
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && v[off + k - 1]! < v[off + k + 1]!)
          ? v[off + k + 1]!
          : v[off + k - 1]! + 1
      let y = x - k
      while (x < n && y < m && a[a0 + x] === b[b0 + y]) {
        x++
        y++
      }
      v[off + k] = x
      if (x >= n && y >= m) return backtrack(trace, v, d, k, off, a, b, a0, b0)
    }
  }
  return []
}

function backtrack(
  trace: Int32Array[],
  last: Int32Array,
  dEnd: number,
  kEnd: number,
  off: number,
  a: string[],
  b: string[],
  a0: number,
  b0: number,
): [number, number][] {
  const out: [number, number][] = []
  let x = last[off + kEnd]!
  let y = x - kEnd
  for (let d = dEnd; d > 0; d--) {
    const v = trace[d]!
    const k = x - y
    const prevK = k === -d || (k !== d && v[off + k - 1]! < v[off + k + 1]!) ? k + 1 : k - 1
    const px = v[off + prevK]!
    const py = px - prevK
    while (x > px && y > py && a[a0 + x - 1] === b[b0 + y - 1]) {
      out.push([a0 + x - 1, b0 + y - 1])
      x--
      y--
    }
    x = px
    y = py
  }
  while (x > 0 && y > 0) {
    out.push([a0 + x - 1, b0 + y - 1])
    x--
    y--
  }
  return out.reverse()
}
