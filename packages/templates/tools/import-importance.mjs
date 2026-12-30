// SPDX-License-Identifier: MIT
/**
 * Imports the Dot scoring package (docs/spec/template-semantics.md, Importance and the
 * library's order, Where it comes from): a TSV of `id<TAB>importance<TAB>occasion ids`.
 * Checks the whole file first; with any error it writes nothing. Otherwise it sets each
 * template's `importance` and merges the occasions into its `occasions` (at most 5),
 * keeping every other byte.
 *
 *   node packages/templates/tools/import-importance.mjs <file.tsv> [--dry-run]
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readOccasions } from '../scripts/occasion-names.mjs'
import { setAt } from './lib/json-text-edit.mjs'

const MAX_OCCASIONS = 5
const templatesDir = fileURLToPath(new URL('../templates', import.meta.url))

/**
 * The changes a TSV makes: template id → new file text (only files that change), and the
 * errors of its lines (no changes when there are any).
 * @param {string} tsv
 * @param {(id: string) => string | undefined} read a template's file text, undefined when none
 * @param {Set<string>} occasionIds the occasion vocabulary's ids
 */
export function planImportance(tsv, read, occasionIds) {
  /** @type {string[]} */
  const errors = []
  /** @type {Map<string, string>} */
  const changes = new Map()
  /** @type {Map<string, number>} */
  const seen = new Map()
  tsv.split(/\r?\n/).forEach((line, i) => {
    const at = `line ${i + 1}`
    if (!line.trim() || line.startsWith('#')) return
    const cols = line.split('\t')
    if (cols.length < 2 || cols.length > 3) {
      const n = cols.length
      errors.push(
        `${at}: ${n} column${n === 1 ? '' : 's'}, expected id, importance and occasion ids`,
      )
      return
    }
    const [id, value, list = ''] = cols
    const text = read(id)
    if (text === undefined) return void errors.push(`${at}: no template "${id}"`)
    if (seen.has(id)) return void errors.push(`${at}: "${id}" again (line ${seen.get(id)})`)
    seen.set(id, i + 1)
    if (!/^\d+$/.test(value) || Number(value) > 100)
      return void errors.push(`${at}: importance "${value}" must be an integer 0-100`)
    const added = list ? list.split(',') : []
    const unknown = added.filter((o) => !occasionIds.has(o))
    if (unknown.length)
      return void errors.push(...unknown.map((o) => `${at}: unknown occasion "${o}"`))
    const own = JSON.parse(text).occasions ?? []
    const occasions = [...new Set([...own, ...added])]
    if (occasions.length > MAX_OCCASIONS)
      return void errors.push(
        `${at}: ${id} would list ${occasions.length} occasions, at most ${MAX_OCCASIONS}`,
      )
    let out = setAt(text, ['importance'], Number(value), ['created'])
    if (occasions.length > own.length)
      out = setAt(out, ['occasions'], occasions, ['motions', 'looks', 'styles', 'created'])
    // the file read back says what was imported
    const back = JSON.parse(out)
    if (back.importance !== Number(value) || (back.occasions ?? []).join() !== occasions.join())
      return void errors.push(`${at}: ${id} could not be edited (a key it names twice?)`)
    if (out !== text) changes.set(id, out)
  })
  return { errors, changes: errors.length ? new Map() : changes }
}

function main(argv) {
  const file = argv.find((a) => !a.startsWith('--'))
  if (!file) {
    console.error(
      'usage: node packages/templates/tools/import-importance.mjs <file.tsv> [--dry-run]',
    )
    process.exit(2)
  }
  const read = (id) => {
    if (!/^[a-z0-9-]+$/.test(id)) return undefined
    try {
      return readFileSync(join(templatesDir, `${id}.json`), 'utf8')
    } catch {
      return undefined
    }
  }
  const occasionIds = new Set(readOccasions().map((o) => o.id))
  const { errors, changes } = planImportance(readFileSync(file, 'utf8'), read, occasionIds)
  if (errors.length) {
    for (const e of errors) console.error(e)
    console.error(`${errors.length} error(s); nothing written`)
    process.exit(1)
  }
  if (!argv.includes('--dry-run'))
    for (const [id, text] of changes) writeFileSync(join(templatesDir, `${id}.json`), text)
  console.log(
    `${changes.size} template(s) ${argv.includes('--dry-run') ? 'would change' : 'changed'}`,
  )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2))
