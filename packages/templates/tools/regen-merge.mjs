#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Carry a regenerated template onto the repository's copy (docs/spec/svg-asset-library.md,
// 14. Videos after a redraw): <base.json> is the generator's output on the packs the template
// recorded, <next.json> its output with the redrawn assets. Prints the changed values and the
// conflicts (values the repository changed too, taken from next); --write rewrites only those
// values in packages/templates/templates/<id>.json.
//   node packages/templates/tools/regen-merge.mjs <base.json> <next.json> <template id | path> [--write]
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { regenMerge, writeMerge } from './regen-merge-core.mjs'

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'))
if (args.length !== 3) {
  console.error(
    'usage: node packages/templates/tools/regen-merge.mjs <base.json> <next.json> <template id | path> [--write]',
  )
  process.exit(2)
}
const [basePath, nextPath, target] = args
const file = target.endsWith('.json')
  ? target
  : fileURLToPath(new URL(`../templates/${target}.json`, import.meta.url))
const read = (p) => JSON.parse(readFileSync(p, 'utf8'))
const text = readFileSync(file, 'utf8')
const { edits, conflicts } = regenMerge(read(basePath), read(nextPath), JSON.parse(text))
const show = (path) => path.join('/')
for (const e of edits) console.log(`${e.value === undefined ? 'delete' : 'set'}\t${show(e.path)}`)
for (const c of conflicts) console.log(`conflict\t${show(c.path)}`)
console.log(`${edits.length} value(s) changed, ${conflicts.length} conflict(s): ${file}`)
if (process.argv.includes('--write') && edits.length) writeFileSync(file, writeMerge(text, edits))
