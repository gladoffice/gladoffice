// SPDX-License-Identifier: Apache-2.0

/**
 * A unified diff of two texts by lines, the one core of the in-app `text_diff`, the CLI's
 * `text diff` and MCP's `text_diff` (docs/spec/editors/code-text.md, Compare). Three lines of
 * context; text-ops' `applyDiff` takes it back. Line endings and a final newline are not
 * compared. No DOM and no Node APIs.
 */

const CONTEXT = 3
/** Past this many edits Myers' trace grows quadratically: the rest is one replaced block. */
const MAX_EDITS = 2000

type Row = [kind: ' ' | '-' | '+', text: string]

const linesOf = (text: string) => (text === '' ? [] : text.replace(/\r?\n$/, '').split(/\r?\n/))

/** Myers' shortest edit script of a against b, as rows in order. */
function editScript(a: string[], b: string[]): Row[] {
  const n = a.length
  const m = b.length
  const offset = n + m + 1
  const v = new Int32Array(2 * offset + 1)
  const trace: Int32Array[] = []
  for (let d = 0; d <= Math.min(n + m, MAX_EDITS); d++) {
    trace.push(v.slice(offset - d, offset + d + 1))
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && v[offset + k - 1]! < v[offset + k + 1]!)
          ? v[offset + k + 1]!
          : v[offset + k - 1]! + 1
      while (x < n && x - k < m && a[x] === b[x - k]) x++
      v[offset + k] = x
      const y = x - k
      if (x >= n && y >= m) return backtrack(a, b, trace)
    }
  }
  return [...a.map((t): Row => ['-', t]), ...b.map((t): Row => ['+', t])]
}

function backtrack(a: string[], b: string[], trace: Int32Array[]): Row[] {
  const rows: Row[] = []
  let x = a.length
  let y = b.length
  for (let d = trace.length - 1; d > 0; d--) {
    const at = (k: number) => trace[d]![k + d]!
    const k = x - y
    const prevK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1
    const prevX = at(prevK)
    const prevY = prevX - prevK
    for (; x > prevX && y > prevY; y--) rows.push([' ', a[--x]!])
    if (prevK === k + 1) rows.push(['+', b[--y]!])
    else rows.push(['-', a[--x]!])
  }
  while (x > 0) rows.push([' ', a[--x]!])
  return rows.reverse()
}

/** The rows of a line diff of a against b, in order. */
export function lineEdits(a: string[], b: string[]): Row[] {
  // the shared ends stay out of Myers, so a long append or a change in a large file stays small
  let head = 0
  while (head < a.length && head < b.length && a[head] === b[head]) head++
  let tail = 0
  while (tail < a.length - head && tail < b.length - head && a.at(-1 - tail) === b.at(-1 - tail))
    tail++
  return [
    ...a.slice(0, head).map((t): Row => [' ', t]),
    ...editScript(a.slice(head, a.length - tail), b.slice(head, b.length - tail)),
    ...a.slice(a.length - tail).map((t): Row => [' ', t]),
  ]
}

export function textDiff(
  before: string,
  after: string,
  names: { before: string; after: string } = { before: 'a', after: 'b' },
): string {
  const rows = lineEdits(linesOf(before), linesOf(after))
  const changed = rows.flatMap(([kind], i) => (kind === ' ' ? [] : [i]))
  if (!changed.length) return ''
  const out = [`--- ${names.before}`, `+++ ${names.after}`]
  // the lines of a and b before each row
  const aAt: number[] = []
  const bAt: number[] = []
  for (let i = 0, na = 0, nb = 0; i < rows.length; i++) {
    aAt.push(na)
    bAt.push(nb)
    if (rows[i]![0] !== '+') na++
    if (rows[i]![0] !== '-') nb++
  }
  for (let first = 0; first < changed.length;) {
    let last = first
    while (last + 1 < changed.length && changed[last + 1]! - changed[last]! <= 2 * CONTEXT + 1)
      last++
    const from = Math.max(0, changed[first]! - CONTEXT)
    const to = Math.min(rows.length, changed[last]! + CONTEXT + 1)
    const hunk = rows.slice(from, to)
    const oldCount = hunk.filter(([kind]) => kind !== '+').length
    const newCount = hunk.filter(([kind]) => kind !== '-').length
    // an empty side names the line before it, as GNU diff does
    const oldStart = aAt[from]! + (oldCount ? 1 : 0)
    const newStart = bAt[from]! + (newCount ? 1 : 0)
    out.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`)
    for (const [kind, text] of hunk) out.push(kind + text)
    first = last + 1
  }
  return out.join('\n') + '\n'
}
