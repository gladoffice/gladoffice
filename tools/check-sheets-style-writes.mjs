#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Sheets style writes keep formulas (docs/spec/quality.md, Code): Univer's
// FRange.setValue({ s }) and a setValues cell that carries only `s` rewrite each cell, and
// Univer's formula controllers read a cell without `f` as a formula removed, so the formula
// is lost. Style goes through the facade's style setters or setRangeStyleKey (load.ts); a
// style replay without values runs local-only (worksheet-patch.ts). This scan of
// apps/sheets/src (Svelte scripts and markup expressions included) refuses a setValue whose
// argument is an object literal with `s` as its only key (either branch of a `?:`), and a
// setValues whose argument holds such a cell. A style-only cell built elsewhere and passed
// in a variable is not seen; review catches those.
//
//   node tools/check-sheets-style-writes.mjs     exit 1 and a list when a write is refused
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { parse } from 'svelte/compiler'
import ts from 'typescript'

const SKIP = /\/(?:tests?|__tests__|fixtures)\/|\.(?:test|spec)\.[cm]?[jt]sx?$|\.d\.ts$/

/**
 * Files that may hold style-only writes, with how many and why. A count above or below the
 * entry's fails, so the list only shrinks.
 * @type {{ file: string, count: number, reason: string }[]}
 */
export const ALLOWED = [
  {
    file: 'apps/sheets/src/renderer/univer-sync/load.ts',
    count: 8,
    reason:
      'live bug: applyFormatPatchToRange; fixed by fix/sheets-ai-style-formula (setRangeStyleKey, int/b34), drop this entry when it reaches next',
  },
  {
    file: 'apps/sheets/src/renderer/univer-sync/ai-apply.ts',
    count: 2,
    reason:
      'live bug: applyAiHyperlink; fixed by fix/sheets-ai-style-formula (setRangeStyleKey, int/b34), drop this entry when it reaches next',
  },
  {
    file: 'apps/sheets/src/renderer/op-executor/range-copy.ts',
    count: 1,
    reason:
      'live bug: Paste Special › Formats resets the target with { s: null } cells, which drops a target formula (TODO.md)',
  },
]

/** @param {ts.Node} node */
function unwrap(node) {
  while (
    ts.isAsExpression(node) ||
    ts.isParenthesizedExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isTypeAssertionExpression(node) ||
    ts.isNonNullExpression(node)
  )
    node = node.expression
  return node
}

/** @param {ts.Node} node @returns {boolean} */
function styleOnly(node) {
  node = unwrap(node)
  if (ts.isConditionalExpression(node)) return styleOnly(node.whenTrue) || styleOnly(node.whenFalse)
  if (!ts.isObjectLiteralExpression(node) || node.properties.length !== 1) return false
  const [prop] = node.properties
  if (ts.isShorthandPropertyAssignment(prop)) return prop.name.text === 's'
  return (
    ts.isPropertyAssignment(prop) &&
    (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)) &&
    prop.name.text === 's'
  )
}

/**
 * A cell is an object literal; only a sparse matrix's row and column records (numeric keys)
 * are read into, never a cell's own values (`{ f, s: { ul: { s: 1 } } }`).
 * @param {ts.Node} node @returns {boolean}
 */
function holdsStyleOnly(node) {
  if (styleOnly(node)) return true
  const bare = unwrap(node)
  if (
    ts.isObjectLiteralExpression(bare) &&
    !bare.properties.every((p) => p.name && ts.isNumericLiteral(p.name))
  )
    return false
  return ts.forEachChild(node, (child) => holdsStyleOnly(child) || undefined) ?? false
}

/**
 * A Svelte file as TypeScript with its own line numbers: the scripts in place, each markup
 * expression after a `;` where its `{` stood, everything else blank.
 * @param {string} source
 */
function svelteCode(source) {
  const chars = source.replace(/[^\n]/g, ' ').split('')
  /** @param {number} start @param {number} end */
  const keep = (start, end) => {
    for (let i = start; i < end; i++) chars[i] = source[i]
  }
  const ast = /** @type {any} */ (parse(source, { modern: true }))
  for (const script of [ast.instance, ast.module])
    if (script) keep(script.content.start, script.content.end)
  /** @param {any} node */
  const walk = (node) => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) return node.forEach(walk)
    if (node.type === 'Script') return
    for (const key of ['expression', 'declaration']) {
      const e = node[key]
      if (e && typeof e.start === 'number' && e.start > 0) {
        keep(e.start, e.end)
        if (chars[e.start - 1] !== '\n') chars[e.start - 1] = ';'
      }
    }
    for (const [key, value] of Object.entries(node))
      if (key !== 'expression' && key !== 'declaration' && key !== 'metadata') walk(value)
  }
  walk(ast.fragment)
  return chars.join('')
}

/**
 * The 1-based lines of the style-only writes in one file's code.
 * @param {string} source
 * @param {string} name
 */
export function styleOnlyWrites(source, name) {
  if (name.endsWith('.svelte')) {
    source = svelteCode(source)
    name = name.replace(/\.svelte$/, '.ts')
  }
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true)
  /** @type {number[]} */
  const lines = []
  /** @param {ts.Node} node */
  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.arguments.length > 0
    ) {
      const method = node.expression.name.text
      const [arg] = node.arguments
      if (
        (method === 'setValue' && styleOnly(arg)) ||
        (method === 'setValues' && holdsStyleOnly(arg))
      )
        lines.push(file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1)
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return lines
}

/**
 * The problems of the found writes per file against the allowed counts.
 * @param {Map<string, number[]>} found
 * @param {typeof ALLOWED} allowed
 */
export function judge(found, allowed = ALLOWED) {
  /** @type {string[]} */
  const problems = []
  for (const [file, lines] of found) {
    const entry = allowed.find((a) => a.file === file)
    if (lines.length > (entry?.count ?? 0))
      problems.push(`${file}:${lines.join(',')}: style-only setValue/setValues drops formulas`)
  }
  for (const entry of allowed) {
    const n = found.get(entry.file)?.length ?? 0
    if (n < entry.count)
      problems.push(
        `${entry.file}: ${n} of ${entry.count} allowed; lower or drop its ALLOWED entry`,
      )
  }
  return problems
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const git = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' })
  const root = git.stdout.trim()
  const listed = spawnSync(
    'git',
    ['ls-files', '-co', '--exclude-standard', '--', 'apps/sheets/src'],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  )
  /** @type {Map<string, number[]>} */
  const found = new Map()
  for (const file of listed.stdout.split('\n')) {
    if (!/\.(?:[cm]?[jt]sx?|svelte)$/.test(file) || SKIP.test(file)) continue
    let source
    try {
      source = readFileSync(join(root, file), 'utf8')
    } catch {
      continue
    }
    const lines = styleOnlyWrites(source, file)
    if (lines.length) found.set(file, lines)
  }
  const problems = judge(found)
  if (problems.length) {
    console.error(
      'Sheets style writes: a setValue/setValues cell with only `s` drops the cell formula.\n' +
        'Use the facade style setters or setRangeStyleKey (univer-sync/load.ts); ALLOWED only shrinks:\n' +
        problems.map((p) => `  ${p}`).join('\n'),
    )
    process.exit(1)
  }
  console.log('Sheets style writes: no style-only setValue or setValues')
}
