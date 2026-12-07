#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Sheets style writes keep formulas (docs/spec/quality.md, Code): Univer's
// FRange.setValue({ s }) and a setValues cell that carries only `s` rewrite each cell, and
// Univer's formula controllers read a cell without `f` as a formula removed, so the formula
// is lost. Style goes through the facade's style setters or setRangeStyleKey (load.ts); a
// style replay without values runs local-only (worksheet-patch.ts). This scan of
// apps/sheets/src refuses a setValue whose argument is an object literal with `s` as its
// only key, and a setValues whose argument holds such a literal. A style-only cell built
// elsewhere and passed in a variable is not seen; review catches those.
//
//   node tools/check-sheets-style-writes.mjs     exit 1 and a list when a write is refused
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const SKIP = /\/(?:tests?|__tests__|fixtures)\/|\.(?:test|spec)\.[cm]?[jt]sx?$|\.d\.ts$/

/**
 * Files that may hold style-only writes, with how many and why. A count above the entry's
 * fails; a count below it is reported so the entry is lowered.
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

/** @param {ts.Node} node */
function styleOnly(node) {
  node = unwrap(node)
  if (!ts.isObjectLiteralExpression(node) || node.properties.length !== 1) return false
  const [prop] = node.properties
  if (ts.isShorthandPropertyAssignment(prop)) return prop.name.text === 's'
  return (
    ts.isPropertyAssignment(prop) &&
    (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)) &&
    prop.name.text === 's'
  )
}

/** @param {ts.Node} node */
function holdsStyleOnly(node) {
  if (styleOnly(node)) return true
  return ts.forEachChild(node, (child) => holdsStyleOnly(child) || undefined) ?? false
}

/**
 * The 1-based lines of the style-only writes in one file's code.
 * @param {string} source
 * @param {string} name
 */
export function styleOnlyWrites(source, name) {
  if (name.endsWith('.svelte')) {
    const scripts = [...source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    // blank everything but the scripts, so line numbers stay the file's own
    let code = source.replace(/[^\n]/g, ' ')
    for (const m of scripts) {
      const start = (m.index ?? 0) + m[0].indexOf(m[1])
      code = code.slice(0, start) + m[1] + code.slice(start + m[1].length)
    }
    source = code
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
 * Problems and notes for the found writes per file.
 * @param {Map<string, number[]>} found
 * @param {typeof ALLOWED} allowed
 */
export function judge(found, allowed = ALLOWED) {
  /** @type {string[]} */
  const problems = []
  /** @type {string[]} */
  const notes = []
  for (const [file, lines] of found) {
    const entry = allowed.find((a) => a.file === file)
    if (lines.length > (entry?.count ?? 0))
      problems.push(`${file}:${lines.join(',')}: style-only setValue/setValues drops formulas`)
  }
  for (const entry of allowed) {
    const n = found.get(entry.file)?.length ?? 0
    if (n < entry.count)
      notes.push(`${entry.file}: ${n} of ${entry.count} allowed; lower or drop its ALLOWED entry`)
  }
  return { problems, notes }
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
  const { problems, notes } = judge(found)
  for (const note of notes) console.log(note)
  if (problems.length) {
    console.error(
      'Sheets style writes: a setValue/setValues cell with only `s` drops the cell formula.\n' +
        'Use the facade style setters or setRangeStyleKey (univer-sync/load.ts):\n' +
        problems.map((p) => `  ${p}`).join('\n'),
    )
    process.exit(1)
  }
  console.log('Sheets style writes: no style-only setValue or setValues')
}
