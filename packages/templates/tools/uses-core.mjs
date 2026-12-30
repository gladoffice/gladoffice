// SPDX-License-Identifier: MIT
/**
 * Template uses (docs/spec/template-semantics.md, Uses): what the labelling shards hold, the
 * check of Codex's labels and the edit that writes `uses` into a template file. Used by
 * tools/uses.mjs and src/uses.test.ts.
 */
import { guardedEdit, setMember } from './delivery/jobs-core.mjs'

/** a template's lists of ids in the order they are written */
const ORDER = ['tags', 'styles', 'looks', 'motions', 'occasions', 'uses']

/** A template's JSON text with `uses` set (`setIdsText`). */
export const setUsesText = (text, uses) => setIdsText(text, 'uses', uses)

/**
 * A template's JSON text with the id list `key` set: replaced where it is, else right after the
 * nearest list before it in `ORDER` and written like it, in the file's own formatting. Nothing
 * else changes.
 * @param {string} text
 * @param {string} key
 * @param {string[]} ids
 */
export function setIdsText(text, key, ids) {
  const t = JSON.parse(text)
  if (JSON.stringify(t[key]) === JSON.stringify(ids)) return text
  const after = ORDER.slice(0, ORDER.indexOf(key)).findLast((name) => name in t)
  return guardedEdit(
    text,
    (s) => setMember(s, [], key, ids, after ? { after, like: after } : {}),
    (parsed) => {
      parsed[key] = ids
      return key in t ? parsed : reorder(parsed, key, after)
    },
  )
}

/** `parsed` with its last member, `key`, moved right after `after` */
function reorder(parsed, key, after) {
  if (!after) return parsed
  const out = {}
  for (const [name, value] of Object.entries(parsed)) {
    if (name === key) continue
    out[name] = value
    if (name === after) out[key] = parsed[key]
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
