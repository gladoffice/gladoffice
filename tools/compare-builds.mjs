// SPDX-License-Identifier: Apache-2.0
// `node tools/compare-builds.mjs <dist> <dist>`: the files in which two builds differ, byte for
// byte (docs/spec/quality.md, Budgets › Reproducible builds). Two builds of one commit in two
// checkouts must differ in none; exit status 1 when they do.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** Every file below a folder, as paths relative to it. */
function filesOf(root, dir = '') {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? filesOf(root, path) : [path]
  })
}

/** The paths only one build has, and those both have with different bytes. */
export function compareBuilds(a, b) {
  const inA = new Set(filesOf(a))
  const inB = new Set(filesOf(b))
  return {
    onlyA: [...inA].filter((f) => !inB.has(f)).sort(),
    onlyB: [...inB].filter((f) => !inA.has(f)).sort(),
    changed: [...inA]
      .filter((f) => inB.has(f) && !readFileSync(join(a, f)).equals(readFileSync(join(b, f))))
      .sort(),
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [a, b] = process.argv.slice(2)
  if (!a || !b) {
    console.error('Usage: node tools/compare-builds.mjs <dist> <dist>')
    process.exit(2)
  }
  const { onlyA, onlyB, changed } = compareBuilds(a, b)
  for (const f of onlyA) console.log(`only in ${a}: ${f}`)
  for (const f of onlyB) console.log(`only in ${b}: ${f}`)
  for (const f of changed) console.log(`differs: ${f}`)
  const n = onlyA.length + onlyB.length + changed.length
  console.log(n === 0 ? 'The builds are identical.' : `${n} file(s) differ.`)
  process.exit(n === 0 ? 0 : 1)
}
