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
  listbox:
    'a list of several rows or choices (`multiple`, `size`): its own plan (MIGRATION-native-controls.md, Listboxes)',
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
const TYPES = new RegExp(`^(${DATE}|color)$`, 'i')

/**
 * A tag's attributes (after its name), lower-case name to value: quoted, braced (`{…}`, quotes
 * and braces taken off a plain literal) or bare; a Svelte shorthand `{name}` is the attribute
 * `name`. Text inside a value is never an attribute.
 */
function attributes(body) {
  const out = new Map()
  let i = 0
  const space = () => {
    while (i < body.length && /[\s/>]/.test(body[i])) i++
  }
  /** a quoted string or a braced expression from i, to its real end */
  const group = () => {
    const open = body[i]
    if (open !== '{') {
      const end = body.indexOf(open, i + 1)
      const stop = end < 0 ? body.length : end
      const text = body.slice(i + 1, stop)
      i = stop + 1
      return text
    }
    let depth = 0
    let quote = ''
    const start = i
    for (; i < body.length; i++) {
      const c = body[i]
      if (quote) {
        if (c === '\\') i++
        else if (c === quote) quote = ''
      } else if (c === '"' || c === "'" || c === '`') quote = c
      else if (c === '{') depth++
      else if (c === '}' && --depth === 0) break
    }
    const text = body.slice(start + 1, i).trim()
    i++
    // a plain literal: `{'color'}`
    const literal = /^(["'`])([^"'`]*)\1$/.exec(text)
    return literal ? literal[2] : `{${text}}`
  }
  space()
  while (i < body.length) {
    if (body[i] === '{') {
      const text = group()
      // `{name}` is the attribute name; `{...rest}` and `{@attach …}` are none
      if (/^\{[\w$]+\}$/.test(text)) out.set(text.slice(1, -1).toLowerCase(), text)
    } else {
      const start = i
      while (i < body.length && !/[\s=/>]/.test(body[i])) i++
      const name = body.slice(start, i).toLowerCase()
      while (i < body.length && /\s/.test(body[i])) i++
      let value = ''
      if (body[i] === '=') {
        i++
        while (i < body.length && /\s/.test(body[i])) i++
        if (body[i] === '"' || body[i] === "'" || body[i] === '{') value = group()
        else {
          const from = i
          while (i < body.length && !/[\s>]/.test(body[i])) i++
          value = body.slice(from, i)
        }
      }
      if (name) out.set(name, value)
      else i++
    }
    space()
  }
  return out
}

/** JS comments blanked, strings kept (`'//'` in a string is no comment) */
function blankComments(text) {
  let out = ''
  let i = 0
  while (i < text.length) {
    const c = text[i]
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1
      while (j < text.length && text[j] !== c && !(c !== '`' && text[j] === '\n'))
        j += text[j] === '\\' ? 2 : 1
      out += text.slice(i, j + 1)
      i = j + 1
    } else if (c === '/' && text[i + 1] === '/') {
      const end = text.indexOf('\n', i)
      const stop = end < 0 ? text.length : end
      out += ' '.repeat(stop - i)
      i = stop
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2)
      const stop = end < 0 ? text.length : end + 2
      out += text.slice(i, stop).replace(/[^\n]/g, ' ')
      i = stop
    } else {
      out += c
      i++
    }
  }
  return out
}

/** the refused native controls in one file: their kinds and lines */
export function findings(file, text) {
  const found = []
  const lineAt = (index) => text.slice(0, index).split('\n').length
  const add = (kind, index) => found.push({ kind, line: lineAt(index) })
  const blank = (m) => m.replace(/[^\n]/g, ' ')
  // comments name the controls they replace: in a Svelte file HTML comments in the markup and
  // JS comments in its scripts; elsewhere JS comments
  const code = file.endsWith('.svelte')
    ? text
        .replace(/<!--[\s\S]*?-->/g, blank)
        .replace(
          /(<script\b[^>]*>)([\s\S]*?)(<\/script>)/g,
          (_, open, body, close) => open + blankComments(body) + close,
        )
    : blankComments(text)
  for (const { index, tag } of tags(code, 'select')) {
    const list = attributes(tag.slice('<select'.length))
    add(list.has('multiple') || list.has('size') ? 'listbox' : 'select', index)
  }
  for (const m of code.matchAll(/createElement\(\s*["'`]select["'`]/g)) add('select', m.index)
  for (const { index, tag } of tags(code, 'input')) {
    const type = attributes(tag.slice('<input'.length)).get('type')?.trim().toLowerCase()
    if (type && TYPES.test(type)) add(type === 'color' ? 'color' : 'date', index)
  }
  for (const m of code.matchAll(new RegExp(`\\.type\\s*=\\s*["'\`](${DATE}|color)["'\`]`, 'gi')))
    add(m[1].toLowerCase() === 'color' ? 'color' : 'date', m.index)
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
 * @param {{ requireBase?: boolean, reason?: string }} [options] a missing base list is a problem,
 *   not a skip; `reason` says why there is none
 */
export function check(list, read, pending, base = null, { requireBase = false, reason = '' } = {}) {
  const problems = []
  if (!base && requireBase)
    problems.push(
      `${PENDING_FILE}: no list to compare with, so the rule that it only shrinks cannot be checked${reason ? `: ${reason}` : ''}`,
    )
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

/** the counted pending list in a commit, or null (none there, or the first list, which had no counts) */
function listAt(git, commit) {
  try {
    const files = JSON.parse(git('show', `${commit}:${PENDING_FILE}`)).files
    return Object.values(files).some(Array.isArray) ? null : files
  } catch {
    return null
  }
}

/**
 * The list to compare with: the one at the merge base with `next` (`NATIVE_CONTROLS_BASE`
 * names another ref; on `next` itself the parent commit). Never the list in HEAD or a guess
 * from history: with no merge base the check cannot run and says so.
 * @param {(...args: string[]) => string} git
 * @returns {{ state: 'list', commit: string, files: Record<string, Record<string, number>> }
 *   | { state: 'introduced', commit: string } | { state: 'unresolved', reason: string }}
 */
export function resolveBase(git, env) {
  const refs = [env.NATIVE_CONTROLS_BASE, 'origin/next', 'next'].filter(Boolean)
  for (const ref of refs) {
    let at
    try {
      at = git('merge-base', 'HEAD', ref)
      if (at === git('rev-parse', 'HEAD')) at = git('rev-parse', 'HEAD^')
    } catch {
      continue
    }
    const files = listAt(git, at)
    return files ? { state: 'list', commit: at, files } : { state: 'introduced', commit: at }
  }
  return {
    state: 'unresolved',
    reason: `no merge base with ${refs.join(' or ')} (a shallow clone, or no such branch): run \`git fetch origin next\` (and \`git fetch --unshallow\` in a shallow clone), or set NATIVE_CONTROLS_BASE to the branch this change goes into`,
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const read = (file) => readFileSync(join(ROOT, file), 'utf8')
  if (process.argv.includes('--list')) {
    const now = counts(files(), read)
    console.log(JSON.stringify(Object.fromEntries(Object.entries(now).sort()), null, 2))
    process.exit(0)
  }
  const pending = JSON.parse(read(PENDING_FILE)).files
  const base = resolveBase(git, process.env)
  if (base.state === 'introduced')
    console.log(
      `check-native-controls: the merge base ${base.commit.slice(0, 10)} has no ${PENDING_FILE}; this change brings it`,
    )
  const problems = check(files(), read, pending, base.state === 'list' ? base.files : null, {
    requireBase: base.state === 'unresolved',
    reason: base.state === 'unresolved' ? base.reason : '',
  })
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
