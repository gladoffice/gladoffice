// SPDX-License-Identifier: Apache-2.0
/**
 * Which files the Docs fidelity harness runs (tools/docs-fidelity/README.md): the rows of
 * the corpus manifest (MANIFEST.tsv: sha256 path source licence application appVersion size
 * flags kind category confidence class …), filtered, and optionally a seeded sample that
 * keeps every feature flag represented.
 */

import { basename } from 'node:path'

/**
 * The name a corpus file goes by in a run folder and in a Word reference kit
 * (word-ref/make-kit.mjs): its hash prefix and its base name, safe and short.
 */
export const fileId = (row) =>
  (row.sha256 ? row.sha256.slice(0, 12) : 'file') +
  '-' +
  basename(row.path)
    .replace(/[^\w.-]+/g, '_')
    .slice(0, 60)

/** flags that say how a file was written, not what its pages hold: they never pick a stratum */
export const NEUTRAL_FLAGS = new Set([
  'rsid',
  'paraId',
  'customXml',
  'commentsExt',
  'glossary',
  'embeddings',
])

/** The manifest's rows as objects; `flags` is a list. */
export function parseManifest(text) {
  const [head, ...lines] = text.split('\n').filter(Boolean)
  const names = head.split('\t')
  return lines.map((line) => {
    const cells = line.split('\t')
    const row = Object.fromEntries(names.map((name, i) => [name, cells[i] ?? '']))
    return { ...row, flags: row.flags ? row.flags.split(',') : [] }
  })
}

/**
 * The Word documents of the corpus' own `docx/` folder (the ones a Microsoft Office
 * application wrote), at `confidence` ('high', 'medium' or 'any'), with all of `flags`.
 */
export function docxRows(rows, { confidence = 'high', flags = [] } = {}) {
  return rows.filter(
    (row) =>
      row.kind === 'docx' &&
      row.path.startsWith('docx/') &&
      (confidence === 'any' || row.confidence === confidence) &&
      flags.every((flag) => row.flags.includes(flag)),
  )
}

/** A small seeded generator (mulberry32): the same seed always gives the same sample. */
export function seeded(seed) {
  let a = Number(seed) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * `n` rows with every feature represented. A row belongs to the stratum of its rarest
 * layout flag (one not in `neutral`, or `(plain)` without one); the strata share `n` as fairly as their
 * sizes allow (a stratum smaller than its share gives all its rows and the rest go to the
 * larger ones), and a stratum's rows are drawn with the seeded generator. Sorted by path.
 */
export function stratifiedSample(rows, n, seed = 1, neutral = NEUTRAL_FLAGS) {
  if (n >= rows.length) return [...rows].sort((a, b) => a.path.localeCompare(b.path))
  const total = new Map()
  for (const row of rows) for (const flag of row.flags) total.set(flag, (total.get(flag) ?? 0) + 1)
  const strata = new Map()
  for (const row of rows) {
    const layout = row.flags.filter((flag) => !neutral.has(flag))
    layout.sort((a, b) => total.get(a) - total.get(b) || a.localeCompare(b))
    const key = layout[0] ?? '(plain)'
    if (!strata.has(key)) strata.set(key, [])
    strata.get(key).push(row)
  }
  const keys = [...strata.keys()].sort(
    (a, b) => strata.get(a).length - strata.get(b).length || a.localeCompare(b),
  )
  const random = seeded(seed)
  const picked = []
  let left = n
  keys.forEach((key, at) => {
    const members = [...strata.get(key)].sort((a, b) => a.path.localeCompare(b.path))
    const take = Math.min(members.length, Math.floor(left / (keys.length - at)))
    for (let i = members.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1))
      ;[members[i], members[j]] = [members[j], members[i]]
    }
    picked.push(...members.slice(0, take))
    left -= take
  })
  return picked.sort((a, b) => a.path.localeCompare(b.path))
}
