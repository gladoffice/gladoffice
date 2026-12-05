#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Native controls that look or work differently across Chromium, WebKit and WebKitGTK are our
 * own components (docs/spec/shell.md, UI consistency: Selects are our own, Dates are a shared
 * field, Colours are the shared picker, No browser dialogs). Refused:
 *
 *   select      a `<select>` in a `.svelte` file: the shared Select (@gladoffice/ui/svelte/Select.svelte)
 *   date        `<input type="date|time|datetime-local|month|week">` in a `.svelte` file: the shared DateField
 *   color       `<input type="color">` in a `.svelte` file: the shared ColorDropdown or ColorPicker
 *   dialog      `alert(…)`, `window.confirm(…)`, `window.prompt(…)` (also through `globalThis`)
 *               in `.svelte`, `.ts` and `.tsx`: the shared toast, notice or confirm dialog
 *
 * Files that still hold one are listed in PENDING_FILE with their kinds; the list may only
 * shrink: an entry whose file no longer holds the control fails too, so it is taken out.
 * Upstream engine packages, tests and vendored code are not read. A bare `confirm(…)` or
 * `prompt(…)` is not read: it is usually our own function of that name.
 *
 *   node tools/check-native-controls.mjs        exit 1 and a list when a control is refused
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

/** the kinds of refused native controls in one file, with their lines */
export function findings(file, text) {
  const found = []
  const lineAt = (index) => text.slice(0, index).split('\n').length
  const add = (kind, index) => found.push({ kind, line: lineAt(index) })
  if (file.endsWith('.svelte')) {
    // markup only: an HTML comment may name the element it replaces
    const markup = text.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '))
    for (const m of markup.matchAll(/<select\b/g)) add('select', m.index)
    for (const m of markup.matchAll(
      /<input\b[^>]*?\btype\s*=\s*\{?\s*["'`]?(?:date|time|datetime-local|month|week)\b/g,
    ))
      add('date', m.index)
    for (const m of markup.matchAll(/<input\b[^>]*?\btype\s*=\s*\{?\s*["'`]?color\b/g))
      add('color', m.index)
  }
  // code only: comments say these words too
  const code = text.replace(
    /\/\*[\s\S]*?\*\/|(^|[^:\\])\/\/[^\n]*/g,
    (m, lead = '') => lead + m.slice(lead.length).replace(/[^\n]/g, ' '),
  )
  for (const m of code.matchAll(
    // not a method of that name declared with a typed parameter (`alert(message: string)`)
    /(?<![\w$.])(?:(?:window|globalThis|self)\.(?:alert|confirm|prompt)|alert)\s*\((?!\s*[\w$]+\??\s*:)/g,
  ))
    add('dialog', m.index)
  return found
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
 * Every refusal: a control in a file not pending for its kind, and a pending entry whose file
 * no longer holds that kind.
 * @param {string[]} list
 * @param {(file: string) => string} read
 * @param {Record<string, string[]>} pending
 */
export function check(list, read, pending) {
  const problems = []
  const seen = new Map()
  for (const file of list) {
    let text
    try {
      text = read(file)
    } catch {
      continue
    }
    for (const { kind, line } of findings(file, text)) {
      seen.set(`${file}|${kind}`, true)
      if (!pending[file]?.includes(kind))
        problems.push(`${file}:${line}  a native ${kind}: use ${USE[kind]}`)
    }
  }
  for (const [file, kinds] of Object.entries(pending))
    for (const kind of kinds)
      if (!seen.has(`${file}|${kind}`))
        problems.push(
          `${PENDING_FILE}: ${file} holds no native ${kind} now; take it out of the list`,
        )
  return problems
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--list')) {
    // the current state, for the pending list
    const now = {}
    for (const file of files())
      for (const { kind } of findings(file, readFileSync(join(ROOT, file), 'utf8')))
        if (!(now[file] ??= []).includes(kind)) now[file].push(kind)
    console.log(JSON.stringify(Object.fromEntries(Object.entries(now).sort()), null, 2))
    process.exit(0)
  }
  const pending = JSON.parse(readFileSync(join(ROOT, PENDING_FILE), 'utf8')).files
  const problems = check(files(), (file) => readFileSync(join(ROOT, file), 'utf8'), pending)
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
