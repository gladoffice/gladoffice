// SPDX-License-Identifier: MIT
/**
 * Template uses (docs/spec/template-semantics.md, Uses): what the labelling shards hold, the
 * check of Codex's labels and the edit that writes `uses` into a template file. Used by
 * tools/uses.mjs and src/uses.test.ts.
 */
import { guardedEdit, setMember } from './delivery/jobs-core.mjs'

/** the members `uses` follows, the nearest first */
const AFTER = ['occasions', 'looks', 'styles', 'tags']

/**
 * A template's JSON text with `uses` set: replaced where it is, else right after the last of
 * `occasions`, `looks` and `styles` and written like it, in the file's own formatting.
 * Nothing else changes.
 * @param {string} text
 * @param {string[]} uses
 */
export function setUsesText(text, uses) {
  const t = JSON.parse(text)
  if (JSON.stringify(t.uses) === JSON.stringify(uses)) return text
  const after = AFTER.find((key) => key in t)
  return guardedEdit(
    text,
    (s) => setMember(s, [], 'uses', uses, after ? { after, like: after } : {}),
    (parsed) => {
      parsed.uses = uses
      return 'uses' in t ? parsed : reorder(parsed, after)
    },
  )
}

/** `parsed` with its last member, `uses`, moved right after `after` */
function reorder(parsed, after) {
  if (!after) return parsed
  const out = {}
  for (const [key, value] of Object.entries(parsed)) {
    if (key === 'uses') continue
    out[key] = value
    if (key === after) out.uses = parsed.uses
  }
  return out
}

/**
 * The problems of labels (`{ id, u }` or `{ id, uses }` rows) against the templates (`ids`)
 * and the vocabulary (`known`): an unknown or repeated template, an unknown id, more than three
 * uses or a repeated use.
 * @param {{ id: string, u?: string[], uses?: string[] }[]} rows
 * @param {Set<string>} ids
 * @param {Set<string>} known
 */
export function labelProblems(rows, ids, known) {
  const errors = []
  const seen = new Set()
  for (const row of rows) {
    const uses = row.uses ?? row.u
    if (!ids.has(row.id)) errors.push(`unknown template "${row.id}"`)
    if (seen.has(row.id)) errors.push(`"${row.id}" is labelled twice`)
    seen.add(row.id)
    if (!Array.isArray(uses) || uses.length > 3) {
      errors.push(`"${row.id}": 0-3 use ids expected`)
      continue
    }
    if (new Set(uses).size !== uses.length) errors.push(`"${row.id}": a use is repeated`)
    for (const id of uses) if (!known.has(id)) errors.push(`"${row.id}": unknown use "${id}"`)
  }
  return errors
}

/** One template as a labelling shard reads it: id, category, name, description, tags, occasions, its uses now */
export function labelInput(t) {
  let d = t.description ?? ''
  if (d.length > 220) d = `${d.slice(0, 220)}…`
  const row = { id: t.id, c: t.category, n: t.name, d, t: (t.tags ?? []).slice(0, 16) }
  if (t.occasions?.length) row.o = t.occasions
  if (t.uses?.length) row.x = t.uses
  return row
}

/** The vocabulary as a shard reads it: `id [group] Name: definition`, one per line */
export function vocabularyText(rows) {
  return rows.map((u) => `${u.id} [${u.group}] ${u.en}: ${u.definition}\n`).join('')
}
