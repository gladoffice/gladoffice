#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// The Lighthouse LCP check before a formal release (owner decision, 2026-11-26; docs/RELEASE.md,
// Release checks still done by hand; docs/spec/quality.md, Release checks): one command that
// refuses a machine that is not idle, measures Home and every editor's first open with the local
// Chrome, mobile and desktop, three runs each, and prints docs/perf.md's table, failing when a
// mobile median LCP is over 3.0 s (Alpha, owner decision 2026-12-14; Beta goes back to 2.5 s).
//   node tools/release-lcp-check.mjs [--url <address of a running preview or site>]
//     [--out <folder>] [--port 4174] [--runs 3] [--max-load 1.5] [-- <more tools/lighthouse-pages.mjs
//     arguments, such as --only home,music>]
// Without --url it serves the finished build in dist/ with `vite preview` (the release
// commit's `bun run build:web`, docs/RELEASE.md) on --port and stops it afterwards; with --url
// it measures that address (the real hosting after the first deploy). Beta restores the
// performance gate: remove `--perf-report-only` from lighthouseArgs, as from the release suite.
import { spawn, spawnSync } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { loadavg, cpus } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
/** the most the 1-minute load average may be when the check starts (idle runs: 0.5-0.75) */
export const MAX_LOAD = 1.5

/** why this machine is not idle, or null: no build, test or benchmark may be running */
export function idleProblem(load, max = MAX_LOAD) {
  return load <= max
    ? null
    : `The machine is not idle: its 1-minute load is ${load.toFixed(2)}, over ${max}. Stop builds, tests and benchmarks, wait a few minutes, and run again (or raise --max-load).`
}

const SYSTEM_CHROME = {
  linux: [
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ],
  darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
  win32: [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ],
}

/** the local Chrome: CHROME_PATH, else the first system Chrome that exists, else null (the
 * Lighthouse script then takes Playwright's Chromium) */
export function chromePath(env = process.env, exists = existsSync, platform = process.platform) {
  if (env.CHROME_PATH) return env.CHROME_PATH
  return (SYSTEM_CHROME[platform] ?? []).find((path) => exists(path)) ?? null
}

/** the arguments of tools/lighthouse-pages.mjs for the release measurement */
export function lighthouseArgs({ url, out, runs = 3, extra = /** @type {string[]} */ ([]) }) {
  return [
    url,
    '--runs',
    String(runs),
    '--presets',
    'mobile,desktop',
    '--perf-report-only',
    '--lcp',
    '--out',
    out,
    ...extra,
  ]
}

const run = (command, args, cwd = REPO_ROOT) =>
  spawnSync(command, args, { cwd, encoding: 'utf8' }).stdout?.trim() ?? ''

async function waitFor(url, ms = 60_000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    try {
      if ((await fetch(url)).ok) return
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error(`${url} did not answer within ${ms / 1000} s`)
}

async function main() {
  const all = process.argv.slice(2)
  const split = all.indexOf('--')
  const args = split < 0 ? all : all.slice(0, split)
  const extra = split < 0 ? [] : all.slice(split + 1)
  const flag = (name, fallback) => {
    const i = args.indexOf(name)
    return i >= 0 && args[i + 1] ? args[i + 1] : fallback
  }
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-')
  const out = resolve(flag('--out', join(REPO_ROOT, '..', 'tmp', `lcp-release-${stamp}`)))
  const port = Number(flag('--port', 4174))
  const loadBefore = loadavg()[0]
  const problem = idleProblem(loadBefore, Number(flag('--max-load', MAX_LOAD)))
  if (problem) {
    console.error(problem)
    process.exit(2)
  }
  let url = flag('--url', '').replace(/\/$/, '')
  let server = null
  mkdirSync(out, { recursive: true })
  if (!url) {
    if (!existsSync(join(REPO_ROOT, 'dist', 'index.html')))
      throw new Error('dist/ has no build: run `bun run build:web` on the release commit first')
    // another server on the port would be measured in place of this build
    const busy = await fetch(`http://127.0.0.1:${port}/`).then(
      () => true,
      () => false,
    )
    if (busy)
      throw new Error(`port ${port} is in use: stop that server (by its port) or pass --port`)
    const vite = join(REPO_ROOT, 'node_modules', 'vite', 'bin', 'vite.js')
    const log = openSync(join(out, 'preview.log'), 'w')
    server = spawn(
      process.execPath,
      [vite, 'preview', '--config', 'vite.config.ts', '--port', String(port), '--strictPort'],
      { cwd: join(REPO_ROOT, 'apps', 'web'), stdio: ['ignore', log, log] },
    )
    closeSync(log)
    url = `http://127.0.0.1:${port}`
  }
  let status = 1
  try {
    await waitFor(`${url}/`)
    const chrome = chromePath()
    const env = chrome ? { ...process.env, CHROME_PATH: chrome } : process.env
    const child = spawn(
      process.execPath,
      [
        join(REPO_ROOT, 'tools', 'lighthouse-pages.mjs'),
        ...lighthouseArgs({ url, out, runs: Number(flag('--runs', 3)), extra }),
      ],
      { cwd: REPO_ROOT, env, stdio: ['ignore', 'pipe', 'inherit'] },
    )
    let tables = ''
    child.stdout.on('data', (chunk) => (tables += chunk))
    status = await new Promise((done) => child.on('close', (code) => done(code ?? 1)))
    const dirty = run('git', ['status', '--porcelain'])
      ? ', with uncommitted changes (not the release commit)'
      : ''
    const version = chrome ? run(chrome, ['--version']) : "Playwright's Chromium"
    const lighthouse = JSON.parse(
      readFileSync(join(REPO_ROOT, 'node_modules', 'lighthouse', 'package.json'), 'utf8'),
    ).version
    const header = [
      `Lighthouse LCP check, ${new Date().toISOString().slice(0, 10)}: commit ${run('git', ['rev-parse', '--short=10', 'HEAD'])}${dirty}, ${url}.`,
      `Lighthouse ${lighthouse}, ${version}, ${cpus().length} cores, 1-minute load ${loadBefore.toFixed(2)} before and ${loadavg()[0].toFixed(2)} after. Reports: ${out}.`,
    ].join('\n')
    writeFileSync(join(out, 'lcp.md'), `${header}\n\n${tables}`)
    console.log(`${header}\n\n${tables}`)
    console.log(
      status === 0
        ? 'Every mobile LCP is within 3.0 s. Record the tables in docs/perf.md.'
        : 'Not clean (see above): a page over 3.0 s is listed in docs/perf.md with its cause. Record the tables there.',
    )
  } finally {
    server?.kill('SIGTERM')
  }
  process.exitCode = status
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
