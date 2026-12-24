#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Dates, numbers and sorting in shipped code name their locale (docs/spec/quality.md, Code).
// Without one the browser or Node takes the computer's, so one document shows other dates,
// other digits or another order of rows on each computer. Refused:
//   - toLocaleString(), toLocaleDateString() and toLocaleTimeString() without a locale;
//   - Intl.DateTimeFormat, NumberFormat, Collator, ListFormat, RelativeTimeFormat likewise
//     (`Intl.DateTimeFormat().resolvedOptions()`, which asks for the time zone, may stay);
//   - localeCompare() without its second argument, or with undefined there.
// A date in a document is `writtenDate` (@gladoffice/platform/region); an order that is saved
// or compared takes 'en', a list on screen the interface language.
//   node tools/check-locale-calls.mjs    exit 1 and a list when a call is refused
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SHIPPED = /^(?:apps|packages)\/[^/]+\/src\/.*\.(?:ts|mts|mjs|js|svelte)$/
const SKIP = /\/vendor\/|\.(?:test|spec)\.\w+$|\.d\.m?ts$/
// upstream code whose fix waits for the engine's own update; the list only shrinks
const PENDING = new Set(['packages/xlsx-gateway/src/gateway/xlsx-core.ts'])

const CALL =
  /\.(localeCompare|toLocale(?:Date|Time)?String)\s*\(|\bIntl\.(?:DateTimeFormat|NumberFormat|Collator|ListFormat|RelativeTimeFormat)\s*\(/g

/** the arguments of the call whose `(` ends at `from`; only the call is parsed, as a Svelte
 *  file has markup around it */
function argumentsAt(text, from) {
  const source = ts.createSourceFile(
    'call.ts',
    `f(${text.slice(from, from + 4000)}`,
    ts.ScriptTarget.Latest,
    true,
  )
  /** @type {string[]} */
  let args = []
  /** @param {ts.Node} node */
  const find = (node) => {
    if (ts.isCallExpression(node) && node.expression.getStart(source) === 0)
      args = node.arguments.map((arg) => arg.getText(source))
    ts.forEachChild(node, find)
  }
  find(source)
  return args
}

/** the lines (1-based) of `text` with a call that leaves the locale to the computer */
export function refused(text) {
  const out = []
  for (const match of text.matchAll(CALL)) {
    const end = match.index + match[0].length
    if (/^\)\s*\.resolvedOptions\(/.test(text.slice(end, end + 40))) continue
    const locale = argumentsAt(text, end)[match[1] === 'localeCompare' ? 1 : 0]
    if (!locale || locale === 'undefined') out.push(text.slice(0, match.index).split('\n').length)
  }
  return out
}

export const check = (files, read = (file) => readFileSync(join(ROOT, file), 'utf8')) =>
  files
    .filter((file) => SHIPPED.test(file) && !SKIP.test(file) && !PENDING.has(file))
    .flatMap((file) => refused(read(file)).map((line) => `${file}:${line}`))

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = execFileSync('git', ['ls-files', '--', 'apps', 'packages'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  }).split('\n')
  const problems = check(files)
  if (problems.length) {
    console.error(
      "Calls that take the computer's locale (docs/spec/quality.md, Code): name it. A date in a\n" +
        "document is writtenDate (@gladoffice/platform/region), a saved order localeCompare(b, 'en'):",
    )
    for (const problem of problems) console.error(`  ${problem}`)
    process.exitCode = 1
  } else console.log('check:locale-calls: every date, number and comparison names its locale')
}
