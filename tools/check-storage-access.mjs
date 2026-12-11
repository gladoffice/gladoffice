#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Blocked browser storage (docs/spec/quality.md, Code: Blocked storage): where the browser
// refuses site data, reading `localStorage` or `sessionStorage` itself throws a SecurityError,
// and `typeof localStorage` throws with it. A preference goes through
// `@gladoffice/platform/local-pref` (`readLocalPref`, `writeLocalPref`, `removeLocalPref`, or
// `localPrefs` for code that takes a storage); any other read of either global sits inside
// the `try` block of a try statement in the same function. A read is the bare global (unless a
// local binding of that name is in scope), `window.`, `globalThis.` or `self.` with a dot or a
// literal in brackets, or destructured from one of them. Files with reads outside a try are
// listed in ALLOWLIST with a count and a reason; a count above the list's fails, one below it
// fails until the list is lowered, and the list may not grow against the base branch's (the
// base as check-native-controls.mjs resolves it).
//
// A ratchet, not a proof: a storage reached through an alias or a factory called inside a
// `try` elsewhere is a read outside one, which the list names; a computed key is not seen.
// Svelte markup expressions are not read (no storage read there today, and the script blocks
// hold the components' logic). Strings (an exported page's inline script), upstream engine
// packages and tests are not read.
//
//   node tools/check-storage-access.mjs          exit 1 and a list when a read is refused
//   node tools/check-storage-access.mjs --list   the current counts
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveBase } from './check-native-controls.mjs'

const ts = createRequire(import.meta.url)('typescript')
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
export const ALLOWLIST = 'tools/storage-access-allowlist.json'

const ENGINES =
  'docx-engine|pptx-engine|pptx-render|pptx-ops|xlsx-gateway|xlsx-wasm|pdf2docx|html2docx|file-parse|font-metrics|zip-gate'
const SKIP = new RegExp(
  `^packages/(?:${ENGINES})/|/(?:tests?|e2e|__tests__|vendor|node_modules)/|\\.(?:test|spec)\\.|\\.d\\.ts$`,
)
const SOURCE = /\.(?:ts|tsx|js|mjs|svelte)$/
const STORAGE = new Set(['localStorage', 'sessionStorage'])
const GLOBAL = new Set(['globalThis', 'window', 'self'])

const scripts = (text) =>
  [...text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1])

/** The identifiers a binding name (an identifier or a destructuring pattern) declares. */
const bound = (name) =>
  ts.isIdentifier(name)
    ? [name.text]
    : name.elements.flatMap((e) => (ts.isOmittedExpression(e) ? [] : bound(e.name)))

/** The names a scope node declares directly (var hoisting and later-declared shadows aside). */
function declared(scope) {
  const names = []
  if (ts.isFunctionLike(scope)) {
    for (const p of scope.parameters ?? []) names.push(...bound(p.name))
    if (ts.isFunctionExpression(scope) && scope.name) names.push(scope.name.text)
  }
  if (ts.isCatchClause(scope) && scope.variableDeclaration)
    names.push(...bound(scope.variableDeclaration.name))
  if (
    (ts.isForStatement(scope) || ts.isForOfStatement(scope) || ts.isForInStatement(scope)) &&
    scope.initializer &&
    ts.isVariableDeclarationList(scope.initializer)
  )
    for (const d of scope.initializer.declarations) names.push(...bound(d.name))
  if (ts.isSourceFile(scope) || ts.isBlock(scope) || ts.isModuleBlock(scope))
    for (const s of scope.statements) {
      if (ts.isVariableStatement(s))
        for (const d of s.declarationList.declarations) names.push(...bound(d.name))
      else if ((ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s)) && s.name)
        names.push(s.name.text)
      else if (ts.isImportDeclaration(s) && s.importClause) {
        const { name, namedBindings } = s.importClause
        if (name) names.push(name.text)
        if (namedBindings && ts.isNamespaceImport(namedBindings))
          names.push(namedBindings.name.text)
        if (namedBindings && ts.isNamedImports(namedBindings))
          for (const e of namedBindings.elements) names.push(e.name.text)
      }
    }
  return names
}

/** A local binding of this identifier's name is in scope where it is read. */
const local = (node) => {
  for (let at = node.parent; at; at = at.parent) if (declared(at).includes(node.text)) return true
  return false
}

/** Inside the try block of a try statement, before any function boundary. */
const guarded = (node) => {
  for (let at = node; at.parent; at = at.parent) {
    if (ts.isFunctionLike(at)) return false
    if (ts.isTryStatement(at.parent) && at.parent.tryBlock === at) return true
  }
  return false
}

const isGlobal = (node) => ts.isIdentifier(node) && GLOBAL.has(node.text)
const storageKey = (node) =>
  (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && STORAGE.has(node.text)

/** A read of either storage global at this node, or false. */
function read(node) {
  const p = node.parent
  if (ts.isIdentifier(node) && STORAGE.has(node.text)) {
    // a declared name (the destructuring case is read at its binding element) or a property name
    if (
      (ts.isPropertySignature(p) ||
        ts.isPropertyDeclaration(p) ||
        ts.isPropertyAssignment(p) ||
        ts.isMethodDeclaration(p) ||
        ts.isGetAccessor(p) ||
        ts.isSetAccessor(p) ||
        ts.isParameter(p) ||
        ts.isVariableDeclaration(p) ||
        ts.isBindingElement(p) ||
        ts.isImportSpecifier(p) ||
        ts.isFunctionDeclaration(p)) &&
      (p.name === node || p.propertyName === node)
    )
      return false
    if (ts.isPropertyAccessExpression(p) && p.name === node) return isGlobal(p.expression)
    return !local(node)
  }
  if (ts.isElementAccessExpression(node))
    return isGlobal(node.expression) && storageKey(node.argumentExpression)
  if (ts.isBindingElement(node) && ts.isObjectBindingPattern(p)) {
    const key = node.propertyName ?? node.name
    const from = ts.isVariableDeclaration(p.parent) ? p.parent.initializer : undefined
    return !!from && isGlobal(from) && ts.isIdentifier(key) && STORAGE.has(key.text)
  }
  return false
}

/** Unguarded reads of either storage global in one source text. */
export function unguarded(file, text) {
  const sources = file.endsWith('.svelte') ? scripts(text) : [text]
  let count = 0
  for (const source of sources) {
    const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind)
    const visit = (node) => {
      if (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) return
      if (read(node) && !guarded(node)) count++
      ts.forEachChild(node, visit)
    }
    visit(sf)
  }
  return count
}

/**
 * Problems for the given files against the allowlist, and against the base branch's list
 * (null: not compared; with `requireBase`, a missing base is a problem).
 * @param {string[]} files
 * @param {(file: string) => string} read
 * @param {Record<string, { count: number, why?: string }>} allowlist
 * @param {Record<string, { count: number }> | null} [base]
 * @param {{ requireBase?: boolean, reason?: string }} [options]
 */
export function check(
  files,
  read,
  allowlist,
  base = null,
  { requireBase = false, reason = '' } = {},
) {
  const problems = []
  if (!base && requireBase)
    problems.push(
      `${ALLOWLIST}: no list to compare with, so the rule that it only shrinks cannot be checked${reason ? `: ${reason}` : ''}`,
    )
  const counts = {}
  for (const file of files) {
    const n = unguarded(file, read(file))
    if (n) counts[file] = n
  }
  for (const [file, n] of Object.entries(counts)) {
    const allowed = allowlist[file]?.count ?? 0
    if (n > allowed)
      problems.push(
        `${file}: ${n} read(s) of localStorage or sessionStorage outside a try block (allowed ${allowed}); use @gladoffice/platform/local-pref or a try.`,
      )
  }
  for (const [file, entry] of Object.entries(allowlist)) {
    if ((counts[file] ?? 0) < entry.count)
      problems.push(`${ALLOWLIST}: ${file} now has ${counts[file] ?? 0}; lower its count.`)
    const before = base?.[file]?.count ?? 0
    if (base && entry.count > before)
      problems.push(
        `${ALLOWLIST}: ${file} lists ${entry.count}, the base branch ${before}; the list may only shrink.`,
      )
  }
  return { problems, counts }
}

const git = (...args) =>
  execFileSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    maxBuffer: 64 * 1024 * 1024,
  }).trim()

function main() {
  const globs = ['apps', 'packages'].flatMap((dir) =>
    ['ts', 'tsx', 'js', 'mjs', 'svelte'].map((ext) => `:(glob)${dir}/**/*.${ext}`),
  )
  const files = git('ls-files', '--', ...globs)
    .split('\n')
    .filter((f) => SOURCE.test(f) && !SKIP.test(f))
  const text = (f) => {
    try {
      return readFileSync(join(ROOT, f), 'utf8')
    } catch {
      return '' // left out by a sparse checkout
    }
  }
  const allowlist = JSON.parse(readFileSync(join(ROOT, ALLOWLIST), 'utf8'))
  const base = resolveBase(git, process.env, (commit) => {
    try {
      return JSON.parse(git('show', `${commit}:${ALLOWLIST}`))
    } catch {
      return null
    }
  })
  const { problems, counts } = check(
    files,
    text,
    allowlist,
    base.state === 'list' ? base.files : null,
    {
      requireBase: base.state === 'unresolved',
      reason: base.state === 'unresolved' ? base.reason : '',
    },
  )
  if (process.argv.includes('--list')) {
    console.log(JSON.stringify(counts, null, 2))
    return
  }
  for (const p of problems) console.error(p)
  if (problems.length) process.exit(1)
  console.log(`check:storage-access: ${files.length} files, no unguarded storage read.`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
