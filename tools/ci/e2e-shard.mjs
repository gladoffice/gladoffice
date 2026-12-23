#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * The spec files of one browser shard of a release suite (docs/testing/ci.md, Release suites):
 * Playwright's own --shard deals files out by their number of tests, and WebKit's shards then
 * took 26 to 71 minutes. This one deals out the measured seconds of e2e-times.json.
 *
 *   node tools/ci/e2e-shard.mjs <system> <browser> <index>/<total>
 *     prints the shard's spec files, those GLADOFFICE_E2E_SET leaves out not among them
 *   node tools/ci/e2e-shard.mjs --measure <run id>
 *     writes e2e-times.json from a run's shard reports (kept 7 days; needs gh)
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, matchesGlob } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ignoredSpecs } from '../../e2e/web/ci-specs.ts'
import { shard } from './test-shard.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const TIMES = join(root, 'tools/ci/e2e-times.json')
/** a new spec's seconds until the next --measure: about the mean */
const UNMEASURED = 30

/** The spec files that set `set` runs, by name. */
export function specFiles(set) {
  return readdirSync(join(root, 'e2e/web'), { recursive: true })
    .map((file) => String(file).replaceAll('\\', '/'))
    .filter((file) => file.endsWith('.spec.ts'))
    .filter((file) => !ignoredSpecs(set).some((glob) => matchesGlob(file, glob)))
    .sort()
}

/** The files of shard `index` of `total`; a system without times of its own takes Linux's. */
export function e2eShard(files, { columns, seconds }, system, browser, index, total) {
  const own = columns.indexOf(`${system}-${browser}`)
  const column = own < 0 ? columns.indexOf(`linux-${browser}`) : own
  const part = shard(files, index, total, (file) => seconds[file]?.[column] ?? UNMEASURED)
  // without a file Playwright would run every spec
  if (!part.length) throw new Error(`Shard ${index}/${total} of ${system} ${browser} is empty`)
  return part
}

/** Adds the seconds each spec file of a Playwright JSON report took, without failed attempts. */
export function addSeconds(report, seconds = {}) {
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) {
      // a Windows shard's report names its files by their path there
      const file = spec.file.replaceAll('\\', '/').replace(/^.*\be2e\/web\//, '')
      for (const { results } of spec.tests)
        seconds[file] = (seconds[file] ?? 0) + (results.at(-1)?.duration ?? 0) / 1000
    }
    suite.suites?.forEach(walk)
  }
  report.suites.forEach(walk)
  return seconds
}

function measure(run) {
  const dir = mkdtempSync(join(tmpdir(), 'e2e-times-'))
  const columns = {}
  try {
    const repo = 'gladoffice/gladoffice'
    execFileSync('gh', ['run', 'download', run, '--repo', repo, '-p', 'blob-*', '-D', dir])
    for (const name of readdirSync(dir)) {
      const [, column] = name.match(/^blob-(\w+-\w+)-\d+$/) ?? []
      if (!column) continue
      const cli = ['playwright', 'merge-reports', '--reporter=json', join(dir, name)]
      const out = join(dir, 'report.json')
      const env = { ...process.env, PLAYWRIGHT_JSON_OUTPUT_FILE: out }
      execFileSync('bunx', cli, { cwd: root, env, stdio: 'ignore' })
      addSeconds(JSON.parse(readFileSync(out, 'utf8')), (columns[column] ??= {}))
    }
  } finally {
    rmSync(dir, { recursive: true })
  }
  const names = Object.keys(columns).sort()
  const files = [...new Set(names.flatMap((name) => Object.keys(columns[name])))].sort()
  const row = (file) => names.map((name) => Math.ceil(columns[name][file] ?? 0))
  const seconds = Object.fromEntries(files.map((file) => [file, row(file)]))
  writeFileSync(TIMES, JSON.stringify({ run: Number(run), columns: names, seconds }))
  execFileSync('bunx', ['prettier', '--write', TIMES], { cwd: root })
  console.log(`${files.length} specs, ${names.join(', ')}`)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [system, browser, part] = process.argv.slice(2)
  if (system === '--measure' && /^\d+$/.test(browser ?? '')) measure(browser)
  else {
    const [index, total] = (part ?? '').split('/').map(Number)
    const files = specFiles(process.env.GLADOFFICE_E2E_SET)
    const times = JSON.parse(readFileSync(TIMES, 'utf8'))
    for (const file of e2eShard(files, times, system, browser, index, total))
      console.log(`e2e/web/${file}`)
  }
}
