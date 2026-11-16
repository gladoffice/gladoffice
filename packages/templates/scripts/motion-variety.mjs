// SPDX-License-Identifier: MIT
/**
 * Batch variety of video templates (docs/spec/motion/checker.md, Batch variety): each
 * document's shot sequence and signature move, and the pairs that share one. Warnings only.
 *
 *   node scripts/motion-variety.mjs <id|file.json|file.glad>… [--against-demo] [--demo <file>]
 */
import '../tools/lib/ts-imports.mjs'
import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const TEMPLATES = join(here, '..', 'templates')
/** the software demo, the reference a new video must not resemble: in ../tmp beside the checkout (or a worktree's folder) */
const ROOT = join(here, '..', '..', '..')
const DEMO = [join(ROOT, '..'), join(ROOT, '..', '..')]
  .map((dir) => join(dir, 'tmp', 'motion-craft-2', 'work', 'trials', 'demo-software.glad'))
  .find((file) => existsSync(file))

const { batchVariety, token } = await import('../../artboard/src/video/motion-variety.ts')

/** a template id, a template .json or a .glad: the document and its name */
function load(/** @type {string} */ arg) {
  const file = existsSync(arg) ? arg : join(TEMPLATES, `${arg.replace(/\.json$/, '')}.json`)
  const data = JSON.parse(readFileSync(file, 'utf8'))
  const doc = data.doc ?? data
  return { id: data.id ?? basename(file).replace(/\.(json|glad)$/, ''), doc }
}

const args = process.argv.slice(2)
const d = args.indexOf('--demo')
const demoFile = d >= 0 ? args.splice(d, 2)[1] : DEMO
const against = args.includes('--against-demo') || d >= 0
const items = args.filter((a) => !a.startsWith('--')).map(load)
if (!items.length) {
  console.error(
    'usage: node scripts/motion-variety.mjs <id|file>… [--against-demo] [--demo <file>]',
  )
  process.exit(2)
}
if (against && !demoFile)
  console.warn('! the software demo is not here: give it with --demo <file>')
const reference = against && demoFile ? { ...load(demoFile), id: 'demo' } : undefined
const r = batchVariety(items, reference ? { reference } : {})

const sign = (/** @type {any} */ f) =>
  f.signature ? `${f.signature.kind} @${f.signature.place}` : '-'
console.log('| document | shots | signature |\n| --- | --- | --- |')
for (const [id, f] of r.fingerprints)
  console.log(`| ${id} | ${f.shots.map(token).join(' ')} | ${sign(f)} |`)
if (r.reference)
  console.log(
    `| demo (reference) | ${r.reference.shots.map(token).join(' ')} | ${sign(r.reference)} |`,
  )
console.log(
  '\n| a | b | distance | same sequence | same signature |\n| --- | --- | --- | --- | --- |',
)
for (const p of r.pairs)
  console.log(
    `| ${p.a} | ${p.b} | ${p.distance.toFixed(2)} | ${p.sameSequence ? 'YES' : ''} | ${p.sameSignature ? 'YES' : ''} |`,
  )
for (const f of r.findings) console.warn(`! ${f.message}`)
console.log(`\n${r.findings.length} warning(s) across ${items.length} document(s)`)
