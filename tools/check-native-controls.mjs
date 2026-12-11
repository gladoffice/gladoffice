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
 * in `.svelte`, `.ts` and `.tsx` files. Svelte markup is read by Svelte's parser (its scripts
 * and markup expressions as code); in code a tag is read to its real end, past the `>` of an
 * expression (`disabled={n > 0}`), then by Svelte's parser, or plainly when that cannot read
 * it alone (typed TSX). Files that still hold one are listed in PENDING_FILE with a count per
 * kind; the list may only shrink: a count above the list's fails, a count below it fails until
 * the list is lowered, and the list may not grow against the base (CI's computed base,
 * NATIVE_CONTROLS_BASE, `none` on a first push; by hand the merge base with `next`).
 * Document content that stays native for good is in NATIVE, apart from the list.
 *
 * The check is a ratchet against new native controls, not a proof: a control built from a
 * computed tag name or type (`type={kind}`, `createElement(name)`), a dialog reached through
 * an alias (`const ask = window.confirm`), or markup inside `{@html}` is not seen. Review
 * catches those.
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
import { parse } from 'svelte/compiler'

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
    'a list of several rows or choices (`multiple`, `size`): its own plan (docs/spec/shell.md, The check)',
}

/**
 * Controls that stay native for good: document content, drawn as the file or the export ships
 * it (owner decision, 2026-12-07). Never a place for chrome: those go on the pending list.
 */
export const NATIVE = {
  // the PDF's combo and list fields lie transparent over the page picture and show their
  // text only while focused; a styled closed select would draw the value twice
  'apps/pdf/src/app/components/stage/FormFillControl.svelte': { select: 1, listbox: 1 },
  // a design's form select, drawn on the canvas as the exported site writes it
  'packages/artboard/src/components/canvas/FormBody.svelte': { select: 1 },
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

const TYPES = new RegExp(`^(${DATE}|color)$`, 'i')

/** an attribute's static text ('' for a bare one), or null when it is an expression */
function staticValue(attribute) {
  const { value } = attribute
  if (value === true) return ''
  const parts = Array.isArray(value) ? value : [value]
  let out = ''
  for (const part of parts) {
    if (part.type === 'Text') out += part.data
    else if (part.type === 'ExpressionTag' && part.expression.type === 'Literal')
      out += String(part.expression.value)
    else if (
      part.type === 'ExpressionTag' &&
      part.expression.type === 'TemplateLiteral' &&
      part.expression.expressions.length === 0
    )
      out += part.expression.quasis[0].value.cooked
    else return null
  }
  return out
}

/** the kind of a parsed `<select>` or `<input>` element, or null when it is no native control */
function kindOf(element) {
  const attributes = new Map(
    element.attributes
      .filter((attribute) => attribute.type === 'Attribute')
      .map((attribute) => [attribute.name.toLowerCase(), attribute]),
  )
  if (element.name === 'select')
    return attributes.has('multiple') || attributes.has('size') ? 'listbox' : 'select'
  const type = attributes.get('type')
  const value = type ? staticValue(type)?.trim().toLowerCase() : null
  if (!value || !TYPES.test(value)) return null
  return value === 'color' ? 'color' : 'date'
}

/** the `<select>` and `<input>` elements of Svelte markup, with their offsets */
function* elements(node) {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const child of node) yield* elements(child)
    return
  }
  if (node.type === 'RegularElement' && (node.name === 'select' || node.name === 'input'))
    yield node
  for (const [key, child] of Object.entries(node))
    if (key !== 'parent' && key !== 'attributes' && child && typeof child === 'object')
      yield* elements(child)
}

/** the kind of one tag found in code (JSX or an HTML string), read by Svelte's parser */
function tagKind(name, tag) {
  try {
    const markup = `${tag.replace(/\/$/, '')}>${name === 'select' ? '</select>' : ''}`
    const [element] = elements(parse(markup, { modern: true }).fragment)
    if (element) return kindOf(element)
  } catch {
    // markup Svelte does not read alone (typed TSX handlers, a template string's `${…}`)
  }
  return plainKind(name, tag)
}

/** a plain read of a tag: its `type`, then its attribute names with values and `{…}` blanked */
function plainKind(name, tag) {
  if (name === 'input') {
    const type = /\stype\s*=\s*\{?\s*(["'`])([^"'`]*)\1/i.exec(tag)?.[2]?.trim().toLowerCase()
    return type && TYPES.test(type) ? (type === 'color' ? 'color' : 'date') : null
  }
  let bare = tag.replace(/(["'`])(?:\\.|(?!\1)[^\\])*\1/g, '""')
  while (/\{[^{}]*\}/.test(bare)) bare = bare.replace(/\{[^{}]*\}/g, '')
  return /\s(?:multiple|size)(?=[\s=/>]|$)/i.test(bare) ? 'listbox' : 'select'
}

/** the JavaScript in Svelte markup (expressions, handlers, block tests): node ranges */
function* scripts(node) {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const child of node) yield* scripts(child)
    return
  }
  if (
    typeof node.type === 'string' &&
    /Expression|Identifier|Literal|Pattern|Statement|Declaration|Property/.test(node.type) &&
    typeof node.start === 'number'
  ) {
    yield node
    return
  }
  for (const [key, child] of Object.entries(node))
    if (key !== 'parent' && child && typeof child === 'object') yield* scripts(child)
}

/** the refused controls in code: tags in strings or JSX, built elements, browser dialogs */
function codeFindings(code, add) {
  for (const name of ['select', 'input'])
    for (const { index, tag } of tags(code, name)) {
      const kind = tagKind(name, tag)
      if (kind) add(kind, index)
    }
  for (const m of code.matchAll(/createElement\(\s*["'`]select["'`]/g)) add('select', m.index)
  for (const m of code.matchAll(new RegExp(`\\.type\\s*=\\s*["'\`](${DATE}|color)["'\`]`, 'gi')))
    add(m[1].toLowerCase() === 'color' ? 'color' : 'date', m.index)
  for (const m of code.matchAll(
    // not a method of that name declared with a typed parameter (`alert(message: string)`)
    /(?<![\w$.])(?:(?:window|globalThis|self)\s*\??\.\s*(?:alert|confirm|prompt)|alert)\s*(?:\?\.\s*)?\((?!\s*[\w$]+\??\s*:)/g,
  ))
    add('dialog', m.index)
}

/**
 * The refused native controls in one file: their kinds and lines. Svelte markup is read by
 * Svelte's own parser (elements and attributes as Svelte reads them; comments are none); its
 * scripts, and every other file, as code with JS comments blanked.
 */
export function findings(file, text) {
  const found = []
  const lineAt = (index) => text.slice(0, index).split('\n').length
  const at = (offset) => (kind, index) => found.push({ kind, line: lineAt(offset + index) })
  if (!file.endsWith('.svelte')) {
    codeFindings(blankComments(text), at(0))
    return found
  }
  const root = parse(text, { modern: true })
  for (const element of elements(root.fragment)) {
    const kind = kindOf(element)
    if (kind) at(0)(kind, element.start)
  }
  for (const script of [root.instance, root.module])
    if (script) codeFindings(blankComments(text.slice(script.start, script.end)), at(script.start))
  // a dialog in a handler or another markup expression
  for (const code of scripts(root.fragment))
    codeFindings(blankComments(text.slice(code.start, code.end)), (kind, index) => {
      if (kind === 'dialog') at(code.start)(kind, index)
    })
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
      const listed = (pending[file]?.[kind] ?? 0) + (NATIVE[file]?.[kind] ?? 0)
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
 * The list to compare with: the one at the merge base with the base CI computed
 * (`NATIVE_CONTROLS_BASE`), or by hand with `next` (on `next` itself the parent commit). Never the list in HEAD or a guess
 * from history: with no merge base the check cannot run and says so. check-storage-access.mjs
 * reads its own allowlist through `readList`.
 * @param {(...args: string[]) => string} git
 * @param {Record<string, string | undefined>} env
 * @param {(commit: string) => any} [readList]
 * @returns {{ state: 'list', commit: string, files: any }
 *   | { state: 'introduced', commit: string } | { state: 'unresolved', reason: string }
 *   | { state: 'first' }}
 */
export function resolveBase(git, env, readList = (commit) => listAt(git, commit)) {
  // CI names the base it computed (the PR's first parent, the push's previous commit); by
  // hand, the merge base with `next`
  // the repository's first push has no earlier commit: nothing can have grown
  if (env.NATIVE_CONTROLS_BASE === 'none') return { state: 'first' }
  const refs = env.NATIVE_CONTROLS_BASE ? [env.NATIVE_CONTROLS_BASE] : ['origin/next', 'next']
  for (const ref of refs) {
    let at
    try {
      at = git('merge-base', 'HEAD', ref)
      if (at === git('rev-parse', 'HEAD')) at = git('rev-parse', 'HEAD^')
    } catch {
      continue
    }
    const files = readList(at)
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
  if (base.state === 'first')
    console.log('check-native-controls: no earlier commit (a first push); the list is not compared')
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
