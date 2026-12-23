#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Wall-clock assertions in tests (docs/testing/e2e.md, Timing in tests). A test that compares
// elapsed time with a limit fails when the machine is busy, not when the code is wrong. A
// time compared in a test is one of:
//   - a budget: through expectBudget (tools/testing/perf-gate.mjs), which checks it only on an
//     idle machine or in CI;
//   - a ratio within the same run: the limit is itself a time measured in the test;
//   - a hang guard: a limit far above what a busy machine takes, against an endless or
//     quadratic run, said so in a comment on the line or the three before it ("hang guard").
// This check refuses any other `expect(<time>)` compared with a limit, and the same in a
// node:test `assert`. A time is `performance.now()` or `Date.now()` minus something, or a
// name assigned or pushed one in the same file. A ratchet, not a proof: a time measured in
// the page and handed back under another name is not seen. The upstream engine packages
// keep their tests as GenOffice has them and are not read.
// It also refuses `(await x.boundingBox())!` inside `expect.poll(…)`: an element drawn anew has
// no box for a moment, and a poll whose function throws fails at once instead of trying again.
// A box read by a helper function the poll calls is not seen.
//   node tools/check-timing-asserts.mjs    exit 1 and a list when an assertion is refused
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const ENGINES =
  'docx-engine|pptx-engine|pptx-render|pptx-ops|xlsx-gateway|xlsx-wasm|pdf2docx|html2docx|file-parse|font-metrics|zip-gate'
const TEST_FILE =
  /(?:^|\/)(?:tests?|e2e)\/.*\.(?:ts|mts|mjs|js)$|\.(?:test|spec)\.(?:ts|mts|mjs|js)$/
// this check's own tests hold its refused examples as text
const SKIP = new RegExp(
  `^packages/(?:${ENGINES})/|(?:^|/)node_modules/|\\.d\\.m?ts$|^tools/tests/check-timing-asserts\\.test\\.mjs$`,
)

/** a file that reads a clock at all */
const CLOCK = /\b(?:performance\.now|Date\.now)\(\)/
const NOW = /\b(?:performance\.now|Date\.now)\(\)\s*-\s/
const ALLOWED = /hang guard/i
/**
 * a subject that is only a name saying it is a time taken, such as one a page measured and
 * handed back (`ms`, `openMs`); a media time (`durationMs`, `startMs`) is no such name
 */
const SAYS_TIME = /^\s*(?:ms|(?!duration|start|end|offset|time)[a-z]\w*Ms|elapsed|latency|took)\s*$/

/**
 * What a file calls time: `clocks`, the names set to `now()` (`const t0 = performance.now()`),
 * and `names`, those given an elapsed time (`now() - …` or `… - <clock>`), assigned or pushed.
 */
export function timeNames(text) {
  const clocks = new Set()
  for (const m of text.matchAll(/(\w+)\s*=\s*(?:performance\.now|Date\.now)\(\)\s*(?=$|[\n;,)])/gm))
    clocks.add(m[1])
  const names = new Set()
  const elapsed = (line) =>
    NOW.test(line) ||
    [...clocks].some((clock) => new RegExp(`-\\s*${clock}\\b(?![[.(!])`).test(line))
  for (const line of text.split('\n')) {
    if (!elapsed(line)) continue
    const assigned = /(?:\b(?:const|let|var)\s+)?(\w+)\s*(?:[+-]?=)(?!=)/.exec(line)
    if (assigned) names.add(assigned[1])
    const pushed = /(\w+)\.push\(/.exec(line)
    if (pushed) names.add(pushed[1])
  }
  // one of those times picked out: `steps[i]`, `steps.at(-1)`, `median(steps)`, `Math.max(…)`
  for (const m of text.matchAll(
    /(\w+)\s*=\s*(?:(\w+)(?:\[|\.at\()|(?:median|Math\.(?:min|max))\(\.{0,3}(\w+))/g,
  ))
    if (names.has(m[2] ?? m[3])) names.add(m[1])
  return { clocks, names, elapsed }
}

/**
 * The upper limits a test asserts: `{ subject, limit, node }` of `expect(a).toBeLessThan(b)`,
 * `expect(a < b).toBe(true)` and `assert(a < b)`. A lower limit (it waited at least …) is
 * easier to meet on a busy machine, so it is none.
 */
function upperLimits(source) {
  const out = []
  const isLess = (node) =>
    ts.isBinaryExpression(node) &&
    (node.operatorToken.kind === ts.SyntaxKind.LessThanToken ||
      node.operatorToken.kind === ts.SyntaxKind.LessThanEqualsToken)
  const comparisons = (part, node) => {
    if (isLess(part)) out.push({ subject: part.left, limit: part.right, node })
    ts.forEachChild(part, (child) => comparisons(child, node))
  }
  const visit = (node) => {
    ts.forEachChild(node, visit)
    if (!ts.isCallExpression(node) || !node.arguments.length) return
    const callee = node.expression
    if (/^assert(?:\.ok)?$/.test(callee.getText(source))) comparisons(node.arguments[0], node)
    if (!ts.isPropertyAccessExpression(callee) || !ts.isCallExpression(callee.expression)) return
    const { expression, arguments: subjects } = callee.expression
    if (!subjects.length || !/^expect(?:\.soft)?$/.test(expression.getText(source))) return
    if (/^toBeLessThan(?:OrEqual)?$/.test(callee.name.text))
      out.push({ subject: subjects[0], limit: node.arguments[0], node })
    if (callee.name.text === 'toBe' && node.arguments[0].kind === ts.SyntaxKind.TrueKeyword)
      comparisons(subjects[0], node)
  }
  visit(source)
  return out
}

/** the lines (1-based) of `text` that compare a time with a fixed limit, unexplained */
export function refused(text) {
  const { names, elapsed } = timeNames(text)
  const measured = (part) =>
    elapsed(part) || [...names].some((name) => new RegExp(`\\b${name}\\b`).test(part))
  const lines = text.split('\n')
  const source = ts.createSourceFile('test.ts', text, ts.ScriptTarget.Latest, true)
  const lineOf = (at) => source.getLineAndCharacterOfPosition(at).line
  const out = new Set()
  for (const { subject, limit, node } of upperLimits(source)) {
    const time = subject.getText(source)
    if (!measured(time) && !SAYS_TIME.test(time)) continue
    // a ratio within the same run: the limit is a time measured in the test too
    if (measured(limit.getText(source))) continue
    const first = lineOf(node.getStart(source))
    const around = lines.slice(Math.max(0, first - 3), lineOf(node.end) + 1)
    if (!around.some((l) => ALLOWED.test(l))) out.add(first + 1)
  }
  return [...out].sort((a, b) => a - b)
}

const calls = (node, method) =>
  ts.isCallExpression(node) &&
  ts.isPropertyAccessExpression(node.expression) &&
  node.expression.name.text === method

/** the lines (1-based) of `text` that take a box as given (`!`) inside `expect.poll(…)` */
export function boxesInPolls(text) {
  if (!text.includes('.boundingBox(') || !text.includes('.poll(')) return []
  const source = ts.createSourceFile('test.ts', text, ts.ScriptTarget.Latest)
  const out = []
  const visit = (node, polled) => {
    if (polled && ts.isNonNullExpression(node)) {
      let box = node.expression
      while (ts.isParenthesizedExpression(box) || ts.isAwaitExpression(box)) box = box.expression
      if (calls(box, 'boundingBox'))
        out.push(source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1)
    }
    ts.forEachChild(node, (child) => visit(child, polled || calls(node, 'poll')))
  }
  visit(source, false)
  return out
}

export function check(files, read = (file) => readFileSync(join(ROOT, file), 'utf8')) {
  const problems = []
  for (const file of files) {
    if (!TEST_FILE.test(file) || SKIP.test(file)) continue
    const text = read(file)
    const lines = [...(CLOCK.test(text) ? refused(text) : []), ...boxesInPolls(text)]
    for (const line of lines) problems.push(`${file}:${line}`)
  }
  return problems
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = execFileSync(
    'git',
    ['ls-files', '--', ...['apps', 'packages', 'e2e', 'tools'].map((d) => `${d}/*.*[jt]s`)],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
  )
    .split('\n')
    .filter(Boolean)
  const problems = check(files)
  if (problems.length) {
    console.error(
      'Wall-clock assertions in tests (docs/testing/e2e.md, Timing in tests): use expectBudget\n' +
        '(tools/testing/perf-gate.mjs), a count or a ratio within the run, or say "hang guard"\n' +
        'in a comment when the limit is far above what a busy machine takes. A box read inside\n' +
        'expect.poll may be null: `?.y ?? NaN`, or `if (!box) return false`, never `!`:',
    )
    for (const problem of problems) console.error(`  ${problem}`)
    process.exitCode = 1
  } else
    console.log('check:timing-asserts: no unexplained wall-clock assertion or box taken as given')
}
