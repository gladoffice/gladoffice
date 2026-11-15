// SPDX-License-Identifier: MIT
// Both colour schemes written into every website and app template (template-semantics.md,
// Colour schemes; docs/spec/editors.md, Light and dark colours, Written out): the scheme and
// its other set's colour map, as the editor's web export works them out. Idempotent: a
// template whose stored scheme is fresh is not rewritten. `--check` writes nothing and lists
// the templates whose stored scheme is missing or differs from a fresh computation (exit 1).
// A Bun script: stylepick's engine imports JSON modules.
// usage: bun tools/store-schemes.ts [--check] [ids...]
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Template } from '@gladoffice/artboard/types'
import { SCHEME_CATEGORIES, sameScheme, storedScheme, withScheme } from './schemes-core'

const DIR = join(import.meta.dir, '..', 'templates')
const args = process.argv.slice(2)
const check = args.includes('--check')
const unknown = args.filter((a) => a.startsWith('--') && a !== '--check')
if (unknown.length) {
  console.error(
    `unknown option ${unknown.join(' ')}; usage: bun tools/store-schemes.ts [--check] [ids...]`,
  )
  process.exit(2)
}
const only = args
  .filter((a) => !a.startsWith('--'))
  .map((a) =>
    a
      .split('/')
      .pop()!
      .replace(/\.json$/, ''),
  )
const files = only.length
  ? only.map((id) => `${id}.json`)
  : readdirSync(DIR)
      .filter((f) => /^(website|mobile-app)-.*\.json$/.test(f))
      .sort()

let written = 0
let fresh = 0
let failed = 0
const stale: string[] = []
const t0 = Date.now()
for (const f of files) {
  const text = readFileSync(join(DIR, f), 'utf8')
  const t = JSON.parse(text) as Template & { colorScheme?: unknown }
  if (!SCHEME_CATEGORIES.has(t.category)) continue
  let scheme
  try {
    scheme = storedScheme(t as Parameters<typeof storedScheme>[0])
  } catch (e) {
    failed++
    console.error(`✗ ${f}: ${(e as Error).message}`)
    continue
  }
  if (sameScheme(t.colorScheme, scheme)) {
    fresh++
    continue
  }
  if (check) {
    stale.push(f.replace(/\.json$/, ''))
    continue
  }
  writeFileSync(join(DIR, f), withScheme(text, scheme))
  written++
}
const s = Math.round((Date.now() - t0) / 100) / 10
if (check) {
  for (const id of stale) console.log(`stale: ${id}`)
  console.log(`${fresh} fresh, ${stale.length} missing or stale, ${failed} failed (${s} s)`)
  if (stale.length || failed) process.exit(1)
} else {
  console.log(`${written} written, ${fresh} already fresh, ${failed} failed (${s} s)`)
  if (failed) process.exit(1)
}
