// SPDX-License-Identifier: Apache-2.0
// node tally.mjs <blind-key.json> <scores-a.json> <scores-b.json>: per-arm averages as a Markdown table.
// The key maps a blind id to a run ("OURS2", or "mode:OURS2" in older rounds, where mode "none"
// is dropped from the label). Each dimension is the mean over both reviewers and all the arm's
// decks; "overall A" and "overall B" show each reviewer alone. Sorted by overall, best first.
// Score files before 2026-11-11 call originality "distinct" (read as originality) and have no
// aesthetics: a dimension a score lacks is left out of its mean, and "-" shows one with no scores.
import { readFileSync } from 'node:fs'
import { armOf } from './arms.mjs'

const DIMS = ['hierarchy', 'layout', 'originality', 'aesthetics', 'content', 'defects', 'overall']
const HEADS = ['Hierarchy', 'Layout', 'Originality', 'Aesthetics', 'Content', 'Defects', 'Overall']
const [keyFile, ...scoreFiles] = process.argv.slice(2)
if (!keyFile || scoreFiles.length !== 2)
  throw new Error('usage: tally.mjs <blind-key.json> <scores-a.json> <scores-b.json>')
const key = JSON.parse(readFileSync(keyFile, 'utf8'))
const label = (run) => armOf(run.replace(/^none:/, ''))

const arms = new Map()
scoreFiles.forEach((file, reviewer) => {
  const seen = new Set()
  for (const s of JSON.parse(readFileSync(file, 'utf8'))) {
    if (!(s.deck in key)) {
      console.error(`${file}: deck ${s.deck} is not in the key`)
      continue
    }
    seen.add(s.deck)
    const arm = label(key[s.deck])
    if (!arms.has(arm)) arms.set(arm, { decks: new Set(), sum: {}, n: {}, overall: [[], []] })
    const a = arms.get(arm)
    a.decks.add(s.deck)
    for (const d of DIMS) {
      const v = s[d] ?? (d === 'originality' ? s.distinct : undefined)
      if (!Number.isFinite(v)) continue
      a.sum[d] = (a.sum[d] ?? 0) + v
      a.n[d] = (a.n[d] ?? 0) + 1
    }
    a.overall[reviewer].push(s.overall)
  }
  for (const id of Object.keys(key))
    if (!seen.has(id)) console.error(`${file}: no score for ${id} (${key[id]})`)
})

const f = (x) => (Number.isFinite(x) ? x.toFixed(2) : '-')
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length
const rows = [...arms].map(([arm, a]) => ({
  arm,
  decks: a.decks.size,
  ...Object.fromEntries(DIMS.map((d) => [d, a.n[d] ? a.sum[d] / a.n[d] : NaN])),
  a: mean(a.overall[0]),
  b: mean(a.overall[1]),
}))
rows.sort((x, y) => y.overall - x.overall)
console.log(`| Arm | Decks | ${HEADS.join(' | ')} | Overall A | Overall B |`)
console.log(`|---|---|${DIMS.map(() => '---|').join('')}---|---|`)
for (const r of rows)
  console.log(
    `| ${r.arm} | ${r.decks} | ${DIMS.map((d) => f(r[d])).join(' | ')} | ${f(r.a)} | ${f(r.b)} |`,
  )
