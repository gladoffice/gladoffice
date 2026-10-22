// SPDX-License-Identifier: MIT
/**
 * The motion showcase as `.glad` files (docs/spec/motion.md, 9.12), for File > Open or the
 * CLI. The app builds the same documents itself at `#/showcase/motion`; this writes them
 * from the registry of this checkout and says what they cover.
 *
 *   node packages/templates/tools/motion-showcase.mjs [--out <dir>] [--check]
 *
 * `--out`: where the files go (default `motion-showcase/` in the current folder).
 * `--check`: write nothing; fail when a registered effect, camera move or transition is
 * missing from the showcase.
 */
import './lib/ts-imports.mjs'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const showcase = await import('../../artboard/src/animation/showcase/index.ts')
// the Animate panel's catalogue (feat/animate-panel) names the effects once it is merged
const catalogue = await import('../../artboard/src/animation/catalogue.ts').catch(() => null)
const names = showcase.namesFrom(catalogue)

const args = process.argv.slice(2)
const check = args.includes('--check')
const outAt = args.indexOf('--out')
const out = resolve(outAt >= 0 ? args[outAt + 1] : 'motion-showcase')

const docs = showcase.motionShowcase(names)
const want = showcase.registryIds()
const seen = { effects: new Set(), camera: new Set(), transitions: new Set() }
for (const { doc } of docs) {
  const ids = showcase.idsIn(doc)
  for (const part of ['effects', 'camera', 'transitions'])
    for (const id of ids[part]) seen[part].add(id)
}
const missing = ['effects', 'camera', 'transitions'].flatMap((part) =>
  want[part].filter((id) => !seen[part].has(id)).map((id) => `${part}: ${id}`),
)

console.log(
  `Registry: ${want.effects.length} effects, ${want.camera.length} camera moves, ${want.transitions.length} transitions; names from ${catalogue ? 'the Animate panel catalogue' : 'the ids (no catalogue)'}.`,
)
for (const { key, doc } of docs) {
  const ids = showcase.idsIn(doc)
  console.log(
    `  ${key}: ${doc.pages.length} pages, ${ids.effects.length} effects, ${ids.camera.length} camera moves, ${ids.transitions.length} transitions`,
  )
}
if (missing.length) {
  console.error(`Missing from the showcase:\n  ${missing.join('\n  ')}`)
  process.exit(1)
}
if (!check) {
  mkdirSync(out, { recursive: true })
  for (const { doc } of docs) {
    const file = showcase.showcaseFile(doc)
    writeFileSync(join(out, file.name), file.text)
  }
  console.log(`Wrote ${docs.length} files to ${out}`)
}
