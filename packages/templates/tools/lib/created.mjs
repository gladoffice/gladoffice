// SPDX-License-Identifier: MIT
/**
 * A template's creation time (docs/spec/template-semantics.md, Creation time): the format,
 * setting it once in a template's JSON text, and dating files by the first commit that
 * added them (tools/backfill-created.mjs).
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { historyPath } from '../../../../tools/packs/snapshots.mjs'

const FORMAT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/

/** why `value` is not a creation time (ISO 8601 UTC to the second), or null */
export function createdProblem(value) {
  if (value === undefined) return 'created required: ISO 8601 UTC to the second (bun run created)'
  if (typeof value !== 'string' || !FORMAT.test(value))
    return `created "${value}" must be ISO 8601 UTC to the second, like 2026-10-29T14:03:22Z`
  const date = new Date(value)
  if (Number.isNaN(date.getTime()) || isoSecond(date) !== value)
    return `created "${value}" is not a real time`
  return null
}

/** `date` as a creation time: ISO 8601 UTC to the second */
export function isoSecond(date = new Date()) {
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z')
}

/**
 * The top-level `"id"` entry of a JSON object text: where its key starts and its value
 * ends, and whether the next key is `"created"`. Only the text before it is scanned.
 */
function idEntry(text) {
  let depth = 0
  let i = 0
  while (i < text.length) {
    const c = text[i]
    if (c === '"') {
      const start = i
      i++
      while (text[i] !== '"') i += text[i] === '\\' ? 2 : 1
      i++
      if (depth !== 1) continue
      let j = i
      while (/\s/.test(text[j])) j++
      if (text[j] !== ':') continue
      if (text.slice(start, i) !== '"id"') continue
      j++
      while (/\s/.test(text[j])) j++
      if (text[j] !== '"') return null
      let end = j + 1
      while (text[end] !== '"') end += text[end] === '\\' ? 2 : 1
      end++
      const next = /^\s*,\s*"created"\s*:/.test(text.slice(end, end + 64))
      return { keyStart: start, valueStart: j, end, nextIsCreated: next }
    }
    if (c === '{' || c === '[') depth++
    else if (c === '}' || c === ']') depth--
    i++
  }
  return null
}

/**
 * The template text with `created` set to `iso` directly after `id`, as one line in the
 * file's own layout, unless it already has one (then the text is returned unchanged).
 */
export function withCreated(text, iso) {
  const entry = idEntry(text)
  if (!entry) throw new Error('no top-level "id"')
  if (entry.nextIsCreated || JSON.parse(text).created !== undefined) return text
  // the whitespace before the id key, and between its key and its value
  let ws = entry.keyStart
  while (ws > 0 && /\s/.test(text[ws - 1])) ws--
  const before = text.slice(ws, entry.keyStart)
  const colon = text.slice(entry.keyStart + 4, entry.valueStart)
  return `${text.slice(0, entry.end)},${before}"created"${colon}${JSON.stringify(iso)}${text.slice(entry.end)}`
}

/**
 * The template text a write produces when `previous` is the text it replaces (null for a
 * new file): its own `created` if it has one, else the previous file's, else `now`.
 */
export function carryCreated(text, previous, now = new Date()) {
  let iso = null
  if (previous) {
    try {
      iso = JSON.parse(previous).created ?? null
    } catch {
      // a previous file that does not parse has no time to keep
    }
  }
  return withCreated(text, iso ?? isoSecond(now))
}

/**
 * Repository path → the earliest author time (seconds) of a commit that added it, following
 * renames, from one `git log` pass (merge commits list no files and are skipped).
 */
function firstAdded(repo) {
  const out = execFileSync(
    'git',
    [
      '-c',
      'diff.renameLimit=200000',
      'log',
      '--reverse',
      '--topo-order',
      '-M',
      '--diff-filter=AR',
      '--name-status',
      '--format=@%at',
      '-z',
    ],
    { cwd: repo, maxBuffer: 1 << 30, encoding: 'utf8' },
  )
  const times = new Map()
  const keep = (path, t) => {
    if (!(times.get(path) <= t)) times.set(path, t)
  }
  const tokens = out.split('\0')
  let t = 0
  for (let k = 0; k < tokens.length; k++) {
    const token = tokens[k].trim()
    if (!token) continue
    if (token.startsWith('@')) t = Number(token.slice(1))
    else if (token === 'A') keep(tokens[++k], t)
    else if (/^R\d*$/.test(token)) {
      const from = tokens[++k]
      const to = tokens[++k]
      keep(to, times.get(from) ?? t)
    }
  }
  return times
}

/**
 * Fill `created` in every `*.json` of `dir` that has none: the first commit that added
 * the file (following renames), or `now` for a file not committed yet. Existing values are
 * never changed. Returns the files changed, by how they were dated.
 */
export function backfillCreated(dir, { now = new Date() } = {}) {
  const history = historyPath(dir)
  const repo = execFileSync('git', ['rev-parse', '--show-toplevel'], {
    cwd: history,
    encoding: 'utf8',
  }).trim()
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
  const missing = []
  for (const file of files) {
    const text = readFileSync(join(dir, file), 'utf8')
    if (withCreated(text, isoSecond(now)) !== text) missing.push({ file, text })
  }
  /** @type {{ git: string[], now: string[] }} */
  const result = { git: [], now: [] }
  if (!missing.length) return result
  const tracked = new Set(
    execFileSync('git', ['ls-files', '-z', '--', '.'], { cwd: history, encoding: 'utf8' })
      .split('\0')
      .filter(Boolean)
      .map((p) => join(dir, p)),
  )
  const times = firstAdded(repo)
  for (const { file, text } of missing) {
    const abs = join(dir, file)
    const path = relative(repo, join(history, file)).split('\\').join('/')
    let seconds = tracked.has(abs) ? times.get(path) : undefined
    if (seconds === undefined && tracked.has(abs)) {
      // added in a merge commit: ask git about this file alone
      const lines = execFileSync('git', ['log', '--follow', '--format=%at', '--', path], {
        cwd: repo,
        encoding: 'utf8',
      })
        .split('\n')
        .filter(Boolean)
      if (lines.length) seconds = Number(lines.at(-1))
    }
    const iso = seconds === undefined ? isoSecond(now) : isoSecond(new Date(seconds * 1000))
    writeFileSync(abs, withCreated(text, iso))
    ;(seconds === undefined ? result.now : result.git).push(file)
  }
  return result
}
