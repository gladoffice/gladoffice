// SPDX-License-Identifier: Apache-2.0
// Which calls of ours in upstream's engine files could be lost without a red test (UPSTREAM.md).
// Each changed place that names something of src/glad/ is taken back to upstream's text alone,
// in memory, and the tests run until the first one fails.
//
//   node tools/hook-tests.mjs <engine> [part of a path[:line]] [another package to ask, as apps/docs]...
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import ts from 'typescript'
import { startVitest } from 'vitest/node'

import { ENGINES, folderOf, vendorCommit } from './upstream.mjs'

const [engine, only = '', ...packages] = process.argv.slice(2)
if (!ENGINES.includes(engine)) {
  console.error('Usage: node tools/hook-tests.mjs <engine> [part of a path[:line]] [package]...')
  process.exit(2)
}
const cwd = join(import.meta.dirname, '..')
/** @param {string[]} args */
const git = (...args) =>
  spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 30 }).stdout
const vendor = vendorCommit(cwd, engine)?.commit ?? ''
if (!vendor) throw new Error(`${engine} has no vendor commit in this history`)

/** @param {string} text */
const parses = (text) =>
  !ts.transpileModule(text, { reportDiagnostics: true, compilerOptions: { target: 99 } })
    .diagnostics?.length

/** @param {string} text the names a file imports from src/glad/ */
const oursIn = (text) =>
  [...text.matchAll(/^import (?!type)([^'";]*?) from '[^']*\/glad\/[^']*'/gm)].flatMap(
    ([, names]) =>
      names
        .replace(/[{}]|\*/g, '')
        .split(',')
        .map((name) => name.trim().split(/\s+as\s+|^as\s+/))
        .flatMap((name) => name.at(-1) || []),
  )

/** @param {string} path the file with each place of ours taken back alone */
function* lostCalls(path) {
  const text = readFileSync(join(cwd, path), 'utf8')
  const names = oursIn(text)
  if (!names.length) return
  const called = new RegExp(`(?<![\\w$.])(?:${names.join('|')})(?![\\w$])`)
  const imports = [...text.matchAll(/^(?:import|export) [^'";]*? from '[^']*'/gm)].map((m) => [
    text.slice(0, m.index).split('\n').length,
    text.slice(0, m.index + m[0].length).split('\n').length,
  ])
  const places = git('diff', '-U0', '--no-renames', vendor, '--', path)
    .split(/^(?=@@ )/m)
    .slice(1)
    .map((hunk) => {
      const [, from, count = '1'] = /^@@ \S+ \+(\d+)(?:,(\d+))? @@/.exec(hunk) ?? []
      const lines = hunk.split('\n').slice(1)
      const side = (/** @type {string} */ sign) =>
        lines.filter((line) => line[0] === sign).map((line) => line.slice(1))
      return { at: +from, count: +count, theirs: side('-'), ours: side('+') }
    })
    .filter(({ at, count }) => !imports.some(([from, to]) => at + count > from && at <= to))
  for (let i = 0; i < places.length; i++) {
    if (!called.test(places[i].ours.join('\n').replace(/\/\/.*/g, ''))) continue
    // a bracket opened in one place and closed in the next: both go together
    for (let more = 1; more < 15; more++) {
      const lines = text.split('\n')
      for (const { at, count, theirs } of places.slice(i, i + more).reverse())
        lines.splice(count ? at - 1 : at, count, ...theirs)
      const without = lines.join('\n')
      if (!parses(without)) continue
      yield {
        id: `${path}:${places[i].at}`,
        line: places[i].ours.find((l) => called.test(l)),
        without,
      }
      break
    }
  }
}

let green = 0
const files = git(
  'diff',
  '--name-only',
  '--no-renames',
  '--diff-filter=M',
  vendor,
  '--',
  `${folderOf(engine)}src/`,
)
for (const path of files.split('\n').filter((name) => name.endsWith('.ts')))
  for (const { id, line, without } of lostCalls(path)) {
    if (!id.includes(only)) continue
    let red = ''
    for (const root of [folderOf(engine), ...packages]) {
      if (red) break
      const lost = {
        name: 'a lost call',
        enforce: /** @type {const} */ ('pre'),
        load: (/** @type {string} */ file) =>
          file.split('?')[0] === join(cwd, path) ? without : undefined,
      }
      const options = {
        root: join(cwd, root),
        watch: false,
        bail: 1,
        reporters: [{}],
        silent: true,
      }
      const vitest = await startVitest('test', [], options, { plugins: [lost] })
      const failed = vitest.state.getFiles().find((file) => file.result?.state === 'fail')
      if (failed) red = failed.name
      await vitest.close()
    }
    if (!red) green++
    console.log(`${red ? 'red  ' : 'GREEN'} ${id} ${red || line?.trim()}`)
  }
console.log(`${green} without a test`)
process.exit(green ? 1 : 0)
