// SPDX-License-Identifier: Apache-2.0
// The style ids stylepick's data knows, for `guide style` (style_prompt) to answer an
// unknown id with the closest ones instead of suggesting the data is missing.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** every style id with an English brief in the data folder (`<hash>/brief/en/NN.json`); empty when it has none */
export function styleIds(data: string): string[] {
  const ids = new Set<string>()
  let buckets: string[]
  try {
    buckets = readdirSync(data).map((d) => join(data, d, 'brief', 'en'))
  } catch {
    return []
  }
  for (const dir of buckets) {
    if (!existsSync(dir)) continue
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
      try {
        for (const id of Object.keys(JSON.parse(readFileSync(join(dir, file), 'utf8')))) ids.add(id)
      } catch {
        // a bucket that does not read is skipped
      }
    }
  }
  return [...ids].sort()
}

/** the ids closest to `wanted`: containing it or it containing them first, then by edit distance */
export function closestStyles(wanted: string, ids: readonly string[], n = 5): string[] {
  const w = wanted.toLowerCase()
  const distance = (a: string, b: string): number => {
    const row = Array.from({ length: b.length + 1 }, (_, i) => i)
    for (let i = 1; i <= a.length; i++) {
      let prev = row[0]!
      row[0] = i
      for (let j = 1; j <= b.length; j++) {
        const tmp = row[j]!
        row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
        prev = tmp
      }
    }
    return row[b.length]!
  }
  return ids
    .map((id) => ({ id, score: id.includes(w) || w.includes(id) ? -1 : distance(w, id) }))
    .sort((a, b) => a.score - b.score || a.id.localeCompare(b.id, 'en'))
    .slice(0, n)
    .map((x) => x.id)
}
