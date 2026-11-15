#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Templates whose catalogue metadata still waits for its translation
 * (docs/spec/template-semantics.md, Translations, Pending catalogue metadata). A template
 * committed English first carries `EN: `-prefixed strings in `i18n`; its id is listed in
 * translations/pending-meta.json until a translator replaces them. scripts/validate.mjs
 * enforces the list both ways.
 *
 *   node scripts/pending-meta.mjs add <ids…>   # list templates committed English first
 *   node scripts/pending-meta.mjs prune        # drop the ids whose metadata is translated
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PENDING_META_FILE = join(ROOT, 'translations', 'pending-meta.json')
const PREFIX = 'EN: '

/** Whether any string of the template's `i18n` (names, descriptions, tags) starts with `EN: `. */
export function hasMetaPlaceholder(template) {
  const strings = (v) =>
    typeof v === 'string'
      ? [v]
      : v && typeof v === 'object'
        ? Object.values(v).flatMap(strings)
        : []
  return strings(template?.i18n).some((s) => s.startsWith(PREFIX))
}

/**
 * Problems of `templates` against the pending list `pending`. `full`: `templates` is the
 * whole catalogue, so a listed id with no template is reported too.
 */
export function pendingMetaProblems(templates, pending, { full = false } = {}) {
  const problems = []
  const listed = new Set(pending)
  if (pending.some((id, i) => i > 0 && !(pending[i - 1] < id)))
    problems.push(
      'translations/pending-meta.json must be sorted, each id once: run node scripts/pending-meta.mjs prune',
    )
  const seen = new Set()
  for (const t of templates) {
    seen.add(t.id)
    const placeholder = hasMetaPlaceholder(t)
    if (placeholder && !listed.has(t.id))
      problems.push(
        `${t.id}.json: i18n has an untranslated "EN: " string: translate it, or, when committing English first, run node scripts/pending-meta.mjs add ${t.id}`,
      )
    else if (!placeholder && listed.has(t.id))
      problems.push(
        `${t.id}.json: listed in translations/pending-meta.json but its i18n has no "EN: " string left: run node scripts/pending-meta.mjs prune`,
      )
  }
  if (full)
    for (const id of listed)
      if (!seen.has(id))
        problems.push(
          `translations/pending-meta.json lists ${id}, which is no template: run node scripts/pending-meta.mjs prune`,
        )
  return problems
}

/** `pending` with `ids` added, sorted, each once. */
export const addPending = (pending, ids) => [...new Set([...pending, ...ids])].sort()

/** The ids of `pending` whose template (`read(id)`, null when gone) still has a placeholder. */
export const prunePending = (pending, read) =>
  [...new Set(pending)].sort().filter((id) => hasMetaPlaceholder(read(id)))

export function readPendingMeta(file = PENDING_META_FILE) {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []
}

export function writePendingMeta(ids, file = PENDING_META_FILE) {
  writeFileSync(file, JSON.stringify(ids, null, 2) + '\n')
}

function readTemplate(id) {
  const file = join(ROOT, 'templates', `${id}.json`)
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
}

/** Drops the listed ids (all, or only `ids`) whose metadata is translated; returns how many. */
/** @param {string[] | null} [ids] */
export function prunePendingMeta(ids = null, file = PENDING_META_FILE) {
  const pending = readPendingMeta(file)
  const check = ids && new Set(ids)
  const kept = [...new Set(pending)]
    .sort()
    .filter((id) => (check && !check.has(id)) || hasMetaPlaceholder(readTemplate(id)))
  writePendingMeta(kept, file)
  return pending.length - kept.length
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2)
  const ids = args.map((a) => /** @type {string} */ (a.split('/').pop()).replace(/\.json$/, ''))
  if (command === 'add' && ids.length) {
    const missing = ids.filter((id) => !readTemplate(id))
    if (missing.length) {
      console.error(`no template ${missing.join(', ')}`)
      process.exit(2)
    }
    const before = readPendingMeta()
    const after = addPending(before, ids)
    writePendingMeta(after)
    console.log(`✓ ${after.length - before.length} added, ${after.length} pending`)
  } else if (command === 'prune') {
    const dropped = prunePendingMeta()
    console.log(`✓ ${dropped} dropped, ${readPendingMeta().length} pending`)
  } else {
    console.error('usage: pending-meta.mjs add <ids…> | prune')
    process.exit(2)
  }
}
