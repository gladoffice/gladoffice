// SPDX-License-Identifier: Apache-2.0
/**
 * Shared pieces of the opt-in corpus round-trip sweeps (docx, xlsx, pdf): find the
 * files under CORPUS_DIRS, bound each file's time, record progress so a hang names
 * its file, check OOXML packages structurally, and write the summary.
 *
 *   CORPUS_DIRS      directories, separated by the platform's path delimiter
 *   CORPUS_LIMIT     at most this many files per format (sorted by path)
 *   CORPUS_REPORT    a JSON summary (counts and paths, never content) goes here
 *   CORPUS_PROGRESS  each file's path is appended here before it is opened
 */
import { appendFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { mkdtempSync, rmSync } from 'node:fs'
import { delimiter, dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'

export const corpusDirs = (process.env.CORPUS_DIRS ?? '').split(delimiter).filter(Boolean)

const ROOT = resolve(import.meta.dirname, '../..')
export const OFFICE_CORPUS = 'fixtures-local/office-corpus'

/** Base for local folders shared by the main checkout and its worktrees. */
export function mainCheckoutParent() {
  const common = spawnSync(
    'git',
    ['-C', ROOT, 'rev-parse', '--path-format=absolute', '--git-common-dir'],
    { encoding: 'utf8' },
  )
  return dirname(common.status === 0 ? dirname(common.stdout.trim()) : ROOT)
}

/**
 * Files under `dirs` whose name matches `pattern`, sorted and capped at CORPUS_LIMIT.
 * Follow links to individual files in a sample. Skip linked directories and the word-pdf and
 * office-pdf folders (Office's reference PDFs, see fixtures/corpus/README.md).
 */
export function corpusFiles(pattern, dirs = corpusDirs) {
  const out = []
  const walk = (dir) => {
    let names
    try {
      names = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of names) {
      const path = join(dir, entry.name)
      if (entry.isDirectory() && (entry.name === 'word-pdf' || entry.name === 'office-pdf'))
        continue
      if (entry.isDirectory()) walk(path)
      // ._name (macOS resource forks) and ~$name (Office lock files) are not documents
      else if (
        (entry.isFile() || entry.isSymbolicLink()) &&
        pattern.test(entry.name) &&
        !/^(\._|~\$)/.test(entry.name)
      ) {
        try {
          const stat = statSync(path)
          if (stat.isFile() && stat.size > 0) out.push(path)
        } catch {
          // unreadable
        }
      }
    }
  }
  for (const dir of dirs) walk(dir)
  out.sort()
  const limit = Number(process.env.CORPUS_LIMIT ?? 0)
  return limit > 0 ? out.slice(0, limit) : out
}

export function noteProgress(file) {
  if (process.env.CORPUS_PROGRESS) appendFileSync(process.env.CORPUS_PROGRESS, `${file}\n`)
}

export class CorpusTimeout extends Error {}

/** Rejects after `ms`. A synchronous hang cannot be interrupted; CORPUS_PROGRESS names it instead. */
export function withTimeout(promise, ms) {
  let timer
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new CorpusTimeout(`timed out after ${ms} ms`)), ms)
    }),
  ]).finally(() => clearTimeout(timer))
}

export function xmllintAvailable() {
  return spawnSync('xmllint', ['--version'], { encoding: 'utf8' }).status === 0
}

/** Names of the given XML parts that xmllint finds not well-formed (empty without xmllint). */
export function malformedParts(parts) {
  const names = Object.keys(parts)
  if (!names.length || !xmllintAvailable()) return []
  const dir = mkdtempSync(join(tmpdir(), 'corpus-wf-'))
  try {
    const files = names.map((name, i) => {
      const file = `${i}.xml`
      writeFileSync(join(dir, file), parts[name])
      return { name, file }
    })
    // bare names in the folder: on Windows the xmllint on PATH (Git's MSYS build) need not
    // spell an absolute path in its messages as we passed it, and then no line matched
    const r = spawnSync('xmllint', ['--noout', '--nonet', ...files.map((f) => f.file)], {
      cwd: dir,
      encoding: 'utf8',
      maxBuffer: 256 << 20,
    })
    const bad = new Set()
    for (const line of r.stderr.split('\n')) {
      const m = /^(.*?):\d+: /.exec(line)
      const hit = m && files.find((f) => f.file === m[1])
      if (hit) bad.add(hit.name)
    }
    return [...bad]
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const decoder = new TextDecoder()

const relsOf = (part) => {
  const slash = part.lastIndexOf('/')
  return `${part.slice(0, slash + 1)}_rels/${part.slice(slash + 1)}.rels`
}

/** Resolve a relationship target against the part that owns it. */
function resolveTarget(part, target) {
  if (target.startsWith('/')) return target.slice(1)
  const stack = part.split('/').slice(0, -1)
  for (const seg of target.split('/')) {
    if (seg === '..') stack.pop()
    else if (seg && seg !== '.') stack.push(seg)
  }
  return stack.join('/')
}

const attr = (tag, name) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(tag)
  return m ? (m[2] ?? m[3]) : undefined
}

/**
 * Package-level problems Word and Excel refuse or "repair": an internal relationship
 * whose target is missing, an r:id used by a part but absent from its relationships,
 * a part without a content type. `only` limits the check to these source parts.
 */
export function packageProblems(entries, only) {
  const problems = []
  const types = entries['[Content_Types].xml'] ? decoder.decode(entries['[Content_Types].xml']) : ''
  const defaults = new Set(
    [...types.matchAll(/<Default\b[^>]*>/g)].map((m) =>
      (attr(m[0], 'Extension') ?? '').toLowerCase(),
    ),
  )
  const overrides = new Set(
    [...types.matchAll(/<Override\b[^>]*>/g)].map((m) => (attr(m[0], 'PartName') ?? '').slice(1)),
  )
  const names = Object.keys(entries).filter((n) => !n.endsWith('/'))
  for (const name of names) {
    if (name === '[Content_Types].xml') continue
    const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
    if (!overrides.has(name) && !defaults.has(ext)) problems.push(`no content type: ${name}`)
  }
  for (const rels of names.filter((n) => n.endsWith('.rels'))) {
    const owner = rels.replace(/(^|\/)_rels\/([^/]+)\.rels$/, '$1$2')
    if (only && !only.has(owner) && !only.has(rels)) continue
    const xml = decoder.decode(entries[rels])
    const ids = new Set()
    for (const m of xml.matchAll(/<Relationship\b[^>]*>/g)) {
      const id = attr(m[0], 'Id')
      if (id) ids.add(id)
      if (attr(m[0], 'TargetMode') === 'External') continue
      const target = attr(m[0], 'Target')
      if (!target || /^[a-z]+:/i.test(target)) continue
      const resolved = resolveTarget(owner, decodeURI(target.split('#')[0]))
      if (resolved && !(resolved in entries)) problems.push(`missing target: ${rels} → ${target}`)
    }
    const ownerXml = entries[owner]
    if (!ownerXml || !/\.xml$/i.test(owner)) continue
    const text = decoder.decode(ownerXml)
    for (const m of text.matchAll(/\br:(?:id|embed|link|pict|dm|lo|qs|cs|href)="([^"]*)"/g)) {
      if (m[1] && !ids.has(m[1])) problems.push(`unknown r:id ${m[1]} in ${owner}`)
    }
  }
  // a part that uses r:ids must have a relationships part
  for (const name of only ?? []) {
    if (!/\.xml$/i.test(name) || !(name in entries) || relsOf(name) in entries) continue
    const text = decoder.decode(entries[name])
    const m = /\br:(?:id|embed|link)="([^"]+)"/.exec(text)
    if (m) problems.push(`unknown r:id ${m[1]} in ${name} (no relationships part)`)
  }
  return problems
}

/**
 * Parts reachable from the package root through used relationships: a relationship
 * counts when its owner part mentions its Id (or the owner is the package or not XML).
 * Parts outside this set are orphans an editor may drop without loss, and so is every
 * part only an orphan points at.
 */
export function referencedParts(entries) {
  const out = new Set()
  const queue = ['']
  while (queue.length) {
    const owner = queue.pop()
    const rels = entries[relsOf(owner)]
    if (!rels) continue
    const ownerText =
      /\.xml$/i.test(owner) && entries[owner] ? decoder.decode(entries[owner]) : null
    for (const m of decoder.decode(rels).matchAll(/<Relationship\b[^>]*>/g)) {
      const id = attr(m[0], 'Id')
      const target = attr(m[0], 'Target')
      if (!target || attr(m[0], 'TargetMode') === 'External') continue
      if (ownerText && id && !ownerText.includes(`"${id}"`)) continue
      const part = resolveTarget(owner, decodeURI(target.split('#')[0]))
      if (out.has(part)) continue
      out.add(part)
      queue.push(part)
    }
  }
  return out
}

/** Group failure messages into classes: digits, quoted strings and paths collapse. */
export function failureClass(message) {
  return String(message)
    .split('\n')[0]
    .replace(/'[^']*'|"[^"]*"/g, '…')
    .replace(/\/[^\s:]+/g, '/…')
    .replace(/\d+/g, 'N')
    .slice(0, 160)
}

/** The innermost frames of an error's stack that are not in node_modules, for the report. */
export function stackTop(error) {
  const lines = String(error?.stack ?? '')
    .split('\n')
    .filter((l) => /^\s+at /.test(l) && !l.includes('node_modules'))
  return lines
    .slice(0, 3)
    .map((l) =>
      l
        .trim()
        .replace(/^at /, '')
        .replace(/\(?\/.*?\/(apps|packages|tools)\//, '($1/'),
    )
    .join(' < ')
}

/** Tally items into a sorted { key: count } object. */
export function tally(keys) {
  const counts = new Map()
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1)
  return Object.fromEntries([...counts].sort((a, b) => b[1] - a[1]))
}

export function writeReport(report) {
  if (process.env.CORPUS_REPORT)
    writeFileSync(process.env.CORPUS_REPORT, JSON.stringify(report, null, 2))
}
