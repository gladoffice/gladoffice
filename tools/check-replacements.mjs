#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Replacement text in the file engines (docs/spec/quality.md, Code: Replacement text). A string
// given to `.replace()` as the new text has its `$&`, `$'`, `$1` and `$$` expanded, so a user's
// text or a name from the file breaks the part it is written to; a function's result is kept
// as it is. New text that is neither a function nor a plain literal is refused, unless a comment
// `replacement-ok: <reason>` stands on the call's first line or the one before. Uses older than
// the check are counted in ALLOWLIST; a file's count may only fall. Upstream's text that a hook of
// ours leaves idle (withoutIdle) is not read, as it never runs.
//   node tools/check-replacements.mjs [--list]    exit 1 on a refused use; --list prints counts
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ts = createRequire(import.meta.url)('typescript')
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
export const ALLOWLIST = 'tools/replacements-allowlist.json'
export const FILES =
  /^(?:apps\/pdf|packages\/(?:docx-engine|pptx-engine|pptx-render|pptx-ops|xlsx-gateway|xlsx-wasm|pdf2docx|html2docx|file-parse|font-metrics|zip-gate|docs-core|sheets-core|ooxml-repair|pptx-artboard|markdown-docx))\/src\/(?!.*\.(?:test|d)\.ts$).*\.(?:ts|tsx|mjs)$/

/**
 * A source text with what `if (GLAD)` leaves idle blanked, its lines kept (UPSTREAM.md): the
 * statements after a hook that ends in a return, and a hook's other branch. A nested function
 * declaration stays, as code before the hook can call it.
 */
export function withoutIdle(text) {
  if (!/^import \{ GLAD \} from '.*\/switch'$/m.test(text)) return text
  const sf = ts.createSourceFile('a.ts', text, ts.ScriptTarget.Latest, true)
  const isHook = (node) => ts.isIfStatement(node) && node.expression.getText() === 'GLAD'
  const returns = (node) =>
    ts.isBlock(node) ? node.statements.some(returns) : ts.isReturnStatement(node)
  const idle = []
  const visit = (node) => {
    if (isHook(node) && node.elseStatement) idle.push(node.elseStatement)
    if (ts.isBlock(node)) {
      const at = node.statements.findIndex((one) => isHook(one) && returns(one.thenStatement))
      if (at >= 0)
        idle.push(...node.statements.slice(at + 1).filter((one) => !ts.isFunctionDeclaration(one)))
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  let live = text
  for (const { pos, end } of idle)
    live = live.slice(0, pos) + live.slice(pos, end).replace(/[^\n]/g, ' ') + live.slice(end)
  return live
}

/** The lines of the refused `.replace()` and `.replaceAll()` calls in one source text. */
export function refused(file, source) {
  const text = withoutIdle(source)
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  const lines = text.split('\n')
  const lineOf = (node) => sf.getLineAndCharacterOfPosition(node.getStart()).line
  const plain = (a) =>
    ts.isFunctionLike(a) ||
    ts.isStringLiteralLike(a) ||
    (ts.isConditionalExpression(a) && plain(a.whenTrue) && plain(a.whenFalse))
  const found = []
  const visit = (node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const { name } = node.expression
      const line = lineOf(name)
      const allowed = /replacement-ok: \S/.test(`${lines[line - 1] ?? ''}\n${lines[line]}`)
      if (/^replace(?:All)?$/.test(name.text) && node.arguments.length === 2)
        if (!plain(node.arguments[1]) && !allowed) found.push(line + 1)
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return found
}

/** Problems of the found lines (by file) against the allowlist's counts. */
export const check = (found, allowlist) =>
  [...new Set([...Object.keys(found), ...Object.keys(allowlist)])].flatMap((file) => {
    const [lines, allowed] = [found[file] ?? [], allowlist[file] ?? 0]
    if (lines.length < allowed) return [`${ALLOWLIST}: lower ${file} to ${lines.length}`]
    if (lines.length === allowed) return []
    return [
      `${file}: ${lines.length} string replacements, ${allowed} allowed (lines ${lines.join(', ')}); give the new one as a function, () => text`,
    ]
  })

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const git = execFileSync('git', ['ls-files', 'apps/pdf/src', 'packages'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  const found = {}
  for (const file of git.split('\n').filter((f) => FILES.test(f))) {
    const lines = refused(file, readFileSync(join(ROOT, file), 'utf8'))
    if (lines.length) found[file] = lines
  }
  if (process.argv.includes('--list')) {
    const counts = Object.entries(found).map(([file, lines]) => [file, lines.length])
    console.log(JSON.stringify(Object.fromEntries(counts), null, 2))
  } else {
    const problems = check(found, JSON.parse(readFileSync(join(ROOT, ALLOWLIST), 'utf8')))
    for (const p of problems) console.error(p)
    if (problems.length) process.exitCode = 1
    else console.log('check:replacements: no new string replacement.')
  }
}
