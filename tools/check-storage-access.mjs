#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Blocked browser storage (docs/spec/quality.md, Code: Blocked storage): where the browser
// refuses site data, reading `localStorage` or `sessionStorage` itself throws a SecurityError,
// and `typeof localStorage` throws with it. A preference goes through
// `@gladoffice/platform/local-pref` (`readLocalPref`, `writeLocalPref`, `removeLocalPref`, or
// `localStore()` for code that takes a storage); any other read of either global sits inside
// the `try` block of a try statement in the same function. Files with uses outside one are
// listed in ALLOWLIST with a count and a reason; a count above the list's fails, one below it
// fails until the list is lowered, so the list only shrinks.
//
// A ratchet, not a proof: a storage reached through an alias or a factory called inside a
// `try` elsewhere is a use outside one, which the list names. Strings (an exported page's
// inline script) are not read. Upstream engine packages and tests are not read.
//
//   node tools/check-storage-access.mjs          exit 1 and a list when a use is refused
//   node tools/check-storage-access.mjs --list   the current counts
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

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

/** The script blocks of a Svelte file; its markup holds no storage reads worth a parser. */
const scripts = (text) =>
  [...text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1])

const isDeclarationName = (node) => {
  const p = node.parent
  return (
    (ts.isPropertySignature(p) ||
      ts.isPropertyDeclaration(p) ||
      ts.isPropertyAssignment(p) ||
      ts.isMethodDeclaration(p) ||
      ts.isGetAccessor(p) ||
      ts.isSetAccessor(p) ||
      ts.isParameter(p) ||
      ts.isVariableDeclaration(p) ||
      ts.isBindingElement(p)) &&
    p.name === node
  )
}

/** Inside the try block of a try statement, before any function boundary. */
const guarded = (node) => {
  for (let at = node; at.parent; at = at.parent) {
    if (ts.isFunctionLike(at)) return false
    if (ts.isTryStatement(at.parent) && at.parent.tryBlock === at) return true
  }
  return false
}

/** Unguarded uses of either storage global in one source text. */
export function unguarded(file, text) {
  const sources = file.endsWith('.svelte') ? scripts(text) : [text]
  let count = 0
  for (const source of sources) {
    const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind)
    const visit = (node) => {
      if (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) return
      if (ts.isIdentifier(node) && STORAGE.has(node.text) && !isDeclarationName(node)) {
        const p = node.parent
        const member = ts.isPropertyAccessExpression(p) && p.name === node
        const ofGlobal = member && ts.isIdentifier(p.expression) && GLOBAL.has(p.expression.text)
        if ((!member || ofGlobal) && !guarded(node)) count++
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
  }
  return count
}

/** Problems for the given files against the allowlist. */
export function check(files, read, allowlist) {
  const problems = []
  const counts = {}
  for (const file of files) {
    const n = unguarded(file, read(file))
    if (n) counts[file] = n
  }
  for (const [file, n] of Object.entries(counts)) {
    const allowed = allowlist[file]?.count ?? 0
    if (n > allowed)
      problems.push(
        `${file}: ${n} use(s) of localStorage or sessionStorage outside a try block (allowed ${allowed}); use @gladoffice/platform/local-pref or a try.`,
      )
  }
  for (const [file, entry] of Object.entries(allowlist))
    if ((counts[file] ?? 0) < entry.count)
      problems.push(`${ALLOWLIST}: ${file} now has ${counts[file] ?? 0}; lower its count.`)
  return { problems, counts }
}

function main() {
  const globs = ['apps', 'packages'].flatMap((dir) =>
    ['ts', 'tsx', 'js', 'mjs', 'svelte'].map((ext) => `:(glob)${dir}/**/*.${ext}`),
  )
  const files = execFileSync('git', ['ls-files', '--', ...globs], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
    .split('\n')
    .filter((f) => SOURCE.test(f) && !SKIP.test(f))
  const read = (f) => {
    try {
      return readFileSync(join(ROOT, f), 'utf8')
    } catch {
      return '' // left out by a sparse checkout
    }
  }
  const allowlist = JSON.parse(readFileSync(join(ROOT, ALLOWLIST), 'utf8'))
  const { problems, counts } = check(files, read, allowlist)
  if (process.argv.includes('--list')) {
    console.log(JSON.stringify(counts, null, 2))
    return
  }
  for (const p of problems) console.error(p)
  if (problems.length) process.exit(1)
  console.log(`check:storage-access: ${files.length} files, no unguarded storage use.`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
