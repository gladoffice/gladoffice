// SPDX-License-Identifier: Apache-2.0
/**
 * Word-by-word comparison of two phoneme strings for the English golden test: both are
 * split into words and marks, aligned (edit distance over words), and each expected word
 * is exact, within the tolerance (phoneme edit distance at most 1 with stress marks
 * ignored) or outside it.
 */

const MARKS = /([;:,.!?—…“”()])/g

const phonemeWords = (ps: string): string[] =>
  ps.replace(MARKS, ' $1 ').split(/\s+/).filter(Boolean)

const isMark = (w: string): boolean => /^[;:,.!?—…“”()]$/.test(w)

function editDistance(a: string, b: string): number {
  const x = [...a]
  const y = [...b]
  let row = y.map((_, j) => j + 1)
  row.unshift(0)
  for (let i = 1; i <= x.length; i++) {
    const next = [i]
    for (let j = 1; j <= y.length; j++) {
      next[j] = Math.min(
        (row[j] ?? 0) + 1,
        (next[j - 1] ?? 0) + 1,
        (row[j - 1] ?? 0) + (x[i - 1] === y[j - 1] ? 0 : 1),
      )
    }
    row = next
  }
  return row[y.length] ?? 0
}

const unstressed = (w: string): string => w.replace(/[ˈˌ]/g, '')
const tolerated = (expected: string, got: string): boolean =>
  editDistance(unstressed(expected), unstressed(got)) <= 1

export interface WordResult {
  expected: string
  got: string | undefined
  verdict: 'exact' | 'tolerated' | 'outside'
}

/** each expected word (marks left out) with the word aligned to it */
export function compareWords(expected: string, got: string): WordResult[] {
  const a = phonemeWords(expected)
  const b = phonemeWords(got)
  const cost = (x: string, y: string) => (x === y ? 0 : tolerated(x, y) ? 0.5 : 1.5)
  const d: number[][] = a.map(() => [])
  const at = (i: number, j: number): number => (i < 0 ? j + 1 : j < 0 ? i + 1 : (d[i]?.[j] ?? 0))
  for (let i = 0; i < a.length; i++)
    for (let j = 0; j < b.length; j++)
      (d[i] as number[])[j] = Math.min(
        at(i - 1, j) + 1,
        at(i, j - 1) + 1,
        at(i - 1, j - 1) + cost(a[i] ?? '', b[j] ?? ''),
      )
  const out: WordResult[] = []
  let i = a.length - 1
  let j = b.length - 1
  while (i >= 0) {
    const x = a[i] ?? ''
    if (j >= 0 && at(i, j) === at(i - 1, j - 1) + cost(x, b[j] ?? '')) {
      const y = b[j] ?? ''
      if (!isMark(x))
        out.push({
          expected: x,
          got: y,
          verdict: x === y ? 'exact' : tolerated(x, y) ? 'tolerated' : 'outside',
        })
      i--
      j--
    } else if (j >= 0 && at(i, j) === at(i, j - 1) + 1) j--
    else {
      if (!isMark(x)) out.push({ expected: x, got: undefined, verdict: 'outside' })
      i--
    }
  }
  return out.reverse()
}
