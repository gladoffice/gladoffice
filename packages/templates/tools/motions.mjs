#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Writes the kinds of motion of animated templates (docs/spec/template-semantics.md, Motions).
 *
 *   node tools/motions.mjs apply <labels.json>
 *       `{ "<template id>": ["<motion id>", …] }`; nothing is written when an entry is wrong.
 *       The templates must be editable: `bun run assets:edit templates` first
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { motionProblems } from '../scripts/validate-core.mjs'
import { readMotions } from '../scripts/style-names.mjs'
import { deleteAt } from './lib/json-text-edit.mjs'
import { setIdsText } from './uses-core.mjs'

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'templates')
const [command, file] = process.argv.slice(2)
if (command !== 'apply' || !file) {
  console.error('usage: node tools/motions.mjs apply <labels.json>')
  process.exit(2)
}
const known = new Set(readMotions().map((m) => m.id))
const errors = []
const writes = []
for (const [id, motions] of Object.entries(JSON.parse(readFileSync(file, 'utf8')))) {
  const path = join(dir, `${id}.json`)
  if (!existsSync(path)) {
    errors.push(`unknown template "${id}"`)
    continue
  }
  const text = readFileSync(path, 'utf8')
  const template = JSON.parse(text)
  errors.push(...motionProblems(motions, template.category, known).map((e) => `${id}: ${e}`))
  // a template without a kind of motion carries no field
  if (!errors.length && (motions.length || template.motions)) {
    const next = motions.length ? setIdsText(text, 'motions', motions) : deleteAt(text, ['motions'])
    if (next !== text) writes.push([path, next])
  }
}
if (errors.length) {
  console.error(`✗ ${errors.length} problem(s):\n  ${errors.join('\n  ')}`)
  process.exit(1)
}
for (const [path, text] of writes) writeFileSync(path, text)
console.log(`✓ ${writes.length} template(s) changed`)
