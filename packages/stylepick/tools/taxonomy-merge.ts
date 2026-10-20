// SPDX-License-Identifier: Apache-2.0
/**
 * bun tools/taxonomy-merge.ts <dir with c*.json> — writes category, era, uses and complexity
 * into data/styles.json. Refuses (exit 1, nothing written) on any unknown id or value.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT, readJson } from './lib/data'
import { applyAssignments, type Assignment, type Taxonomy } from './lib/taxonomy'

const dir = process.argv[2]
if (!dir) throw new Error('usage: bun tools/taxonomy-merge.ts <dir with c*.json>')
const assignments: Record<string, Assignment> = {}
for (const f of readdirSync(dir)
  .filter((f) => /^c\d+\.json$/.test(f))
  .sort())
  Object.assign(assignments, JSON.parse(readFileSync(join(dir, f), 'utf8')))
const { styles, problems } = applyAssignments(
  readJson<{ id: string }[]>('data/styles.json'),
  assignments,
  readJson<Taxonomy>('data/taxonomy.json'),
)
if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}
writeFileSync(join(ROOT, 'data/styles.json'), JSON.stringify(styles, null, 2) + '\n')
console.log(`merged ${Object.keys(assignments).length} assignments`)
