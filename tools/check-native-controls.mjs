#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Native controls that look or work differently across Chromium, WebKit and WebKitGTK are our
 * own components (docs/spec/shell.md, UI consistency: Selects are our own, Dates are a shared
 * field, Colours are the shared picker, No browser dialogs). Refused:
 *
 *   select      a `<select>` tag (markup, JSX or an HTML string) or `createElement('select')`:
 *               the shared Select (@gladoffice/ui/svelte/Select.svelte)
 *   date        an `<input>` of type date, time, datetime-local, month or week, or such a
 *               `.type = '…'`: the shared DateField
 *   color       an `<input type="color">` or `.type = 'color'`: the shared ColorDropdown or ColorPicker
 *   dialog      `alert(…)`, `window.confirm(…)`, `window.prompt(…)` (also through `globalThis`,
 *               `self` and `?.`): the shared toast, notice or confirm dialog
 *
 * in `.svelte`, `.ts` and `.tsx` files. A tag is read to its real end, past the `>` of a
 * Svelte expression (`disabled={n > 0}`). Files that still hold one are listed in PENDING_FILE
 * with a count per kind; the list may only shrink: a count above the list's fails, a count
 * below it fails until the list is lowered, and the list may not grow against the base branch
 * (its copy at the merge base with `next`, or the parent commit on `next` itself).
 * Upstream engine packages, tests and vendored code are not read. A bare `confirm(…)` or
 * `prompt(…)` is not read: it is usually our own function of that name.
 *
 *   node tools/check-native-controls.mjs          exit 1 and a list when a control is refused
 *   node tools/check-native-controls.mjs --list   the current counts, as the pending list holds them
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
export const PENDING_FILE = 'tools/native-controls-pending.json'

const ENGINES = [
  'docx-engine',
  'pptx-engine',
  'pptx-render',
  'pptx-ops',
  'xlsx-gateway',
  'xlsx-wasm',
  'pdf2docx',
  'html2docx',
  'file-parse',
  'font-metrics',
  'zip-gate',
]
const SKIP = new RegExp(
  `^packages/(?:${ENGINES.join('|')})/|/(?:tests?|e2e|__tests__|vendor|node_modules)/|\\.(?:test|spec)\\.`,
)

/** what each kind is replaced by */
export const USE = {
  select: 'the shared Select (@gladoffice/ui/svelte/Select.svelte)',
  date: 'the shared DateField (@gladoffice/ui/svelte/DateField.svelte)',
  color: 'the shared ColorDropdown or ColorPicker (@gladoffice/ui/svelte)',
  dialog: 'the shared toast, notice or confirm dialog (never the browser dialog)',
}

/** the opening tags `<name …>`, each read to its real end (quotes and `{…}` skipped) */
function* tags(text, name) {
  for (const m of text.matchAll(new RegExp(`<${name}\\b`, 'g'))) {
    let depth = 0
    let quote = ''
    let i = m.index + m[0].length
    for (; i < text.length; i++) {
      const c = text[i]
      if (quote) {
        if (c === quote) quote = ''
      } else if (c === '"' || c === "'" || c === '`') quote = c
      else if (c === '{') depth++
      else if (c === '}') depth--
      else if (c === '>' && depth <= 0) break
    }
    yield { index: m.index, tag: text.slice(m.index, i) }
  }
}

const DATE = 'date|time|datetime-local|month|week'
const TYPE = new RegExp(`\\btype\\s*=\\s*\\{?\\s*["'\`]?(${DATE}|color)\\b`)

/** the refused native controls in one file: their kinds and lines */
export function findings(file, text) {
  const found = []
  const lineAt = (index) => text.slice(0, index).split('\n').length
  const add = (kind, index) => found.push({ kind, line: lineAt(index) })
  const blank = (m) => m.replace(/[^\n]/g, ' ')
  // comments name the controls they replace: HTML comments, then JS comments (not `://`)
  const code = text
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(
      /\/\*[\s\S]*?\*\/|(^|[^:\\])\/\/[^\n]*/g,
      (m, lead = '') => lead + blank(m.slice(lead.length)),
    )
  for (const { index } of tags(code, 'select')) add('select', index)
  for (const m of code.matchAll(/createElement\(\s*["'`]select["'`]/g)) add('select', m.index)
  for (const { index, tag } of tags(code, 'input')) {
    const type = TYPE.exec(tag)?.[1]
    if (type) add(type === 'color' ? 'color' : 'date', index)
  }
  for (const m of code.matchAll(new RegExp(`\\.type\\s*=\\s*["'\`](${DATE}|color)["'\`]`, 'g')))
    add(m[1] === 'color' ? 'color' : 'date', m.index)
  for (const m of code.matchAll(
    // not a method of that name declared with a typed parameter (`alert(message: string)`)
    /(?<![\w$.])(?:(?:window|globalThis|self)\s*\??\.\s*(?:alert|confirm|prompt)|alert)\s*(?:\?\.\s*)?\((?!\s*[\w$]+\??\s*:)/g,
  ))
    add('dialog', m.index)
  return found
}

/** the count of each kind per file */
export function counts(list, read) {
  const now = {}
  for (const file of list) {
    let text
    try {
      text = read(file)
    } catch {
      continue
    }
    for (const { kind } of findings(file, text)) {
      now[file] ??= {}
      now[file][kind] = (now[file][kind] ?? 0) + 1
    }
  }
  return now
}

function files() {
  return execFileSync('git', ['ls-files', '-co', '--exclude-standard', '--', 'apps', 'packages'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  })
    .split('\n')
    .filter((f) => /\.(?:svelte|ts|tsx)$/.test(f) && !SKIP.test(f) && !f.endsWith('.d.ts'))
}

/**
 * Every refusal: a control in a file not pending for it, more of a kind than listed, fewer
 * than listed (lower the list), and an entry added or raised against the base branch's list.
 * @param {string[]} list
 * @param {(file: string) => string} read
 * @param {Record<string, Record<string, number>>} pending
 * @param {Record<string, Record<string, number>> | null} [base]
 */
export function check(list, read, pending, base = null) {
  const problems = []
  const now = counts(list, read)
  const lines = new Map()
  for (const file of list) {
    if (!now[file]) continue
    for (const { kind, line } of findings(file, read(file)))
      if (!lines.has(`${file}|${kind}`)) lines.set(`${file}|${kind}`, line)
  }
  for (const [file, kinds] of Object.entries(now))
    for (const [kind, count] of Object.entries(kinds)) {
      const listed = pending[file]?.[kind] ?? 0
      if (count > listed)
        problems.push(
          `${file}:${lines.get(`${file}|${kind}`)}  a native ${kind}${listed ? ` (${count}, the list allows ${listed})` : ''}: use ${USE[kind]}`,
        )
    }
  for (const [file, kinds] of Object.entries(pending))
    for (const [kind, listed] of Object.entries(kinds)) {
      const count = now[file]?.[kind] ?? 0
      if (count < listed)
        problems.push(
          `${PENDING_FILE}: ${file} holds ${count} native ${kind} now, the list ${listed}; lower it`,
        )
      const before = base?.[file]?.[kind] ?? 0
      if (base && listed > before)
        problems.push(
          `${PENDING_FILE}: ${file} lists ${listed} native ${kind}, the base branch ${before}; the list may only shrink`,
        )
    }
  return problems
}

const git = (...args) =>
  execFileSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim()

/** the pending list on the base branch: at the merge base with `next`, or the parent on `next` */
function baseList() {
  for (const ref of [process.env.NATIVE_CONTROLS_BASE, 'origin/next', 'next'].filter(Boolean)) {
    try {
      let at = git('merge-base', 'HEAD', ref)
      if (at === git('rev-parse', 'HEAD')) at = git('rev-parse', 'HEAD^')
      const files = JSON.parse(git('show', `${at}:${PENDING_FILE}`)).files
      // the first list named kinds without counts: nothing to compare
      return Object.values(files).some(Array.isArray) ? null : files
    } catch {
      // no such ref, or no list there yet
    }
  }
  return null
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const read = (file) => readFileSync(join(ROOT, file), 'utf8')
  if (process.argv.includes('--list')) {
    const now = counts(files(), read)
    console.log(JSON.stringify(Object.fromEntries(Object.entries(now).sort()), null, 2))
    process.exit(0)
  }
  const pending = JSON.parse(read(PENDING_FILE)).files
  const problems = check(files(), read, pending, baseList())
  for (const problem of problems) console.error(problem)
  if (problems.length) {
    console.error(
      `\n${problems.length} native control problem(s) (docs/spec/shell.md, UI consistency). ` +
        `${PENDING_FILE} lists the files still to convert; it may only shrink.`,
    )
    process.exit(1)
  }
  const left = Object.keys(pending).length
  console.log(`check-native-controls: no new native control (${left} file(s) still to convert)`)
}
