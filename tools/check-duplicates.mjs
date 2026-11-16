// SPDX-License-Identifier: Apache-2.0
// One copy of each job (docs/spec/quality.md, Code): jscpd over our own sources, with the
// scope in .jscpd.json, and two limits on the duplicated share of lines: code (every format
// but CSS) and CSS (stylesheets and Svelte <style> blocks). On failure, the largest clones.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Most duplicated lines allowed, in percent, a little above the measured share so a new copy
 * fails (2026-11-16, after the reuse audit's third wave: code 0.06 %, CSS 1.73 %).
 */
export const LIMITS = { code: 0.08, css: 1.83 }

const round = (n) => Math.round(n * 100) / 100

/** jscpd's per-format totals as the code and CSS shares of duplicated lines. */
export function shares(formats) {
  const sum = { code: { lines: 0, duplicated: 0 }, css: { lines: 0, duplicated: 0 } }
  for (const [format, { total }] of Object.entries(formats)) {
    const part = format === 'css' ? sum.css : sum.code
    part.lines += total.lines
    part.duplicated += total.duplicatedLines
  }
  const share = ({ lines, duplicated }) => ({
    lines,
    duplicated,
    percent: lines ? round((duplicated / lines) * 100) : 0,
  })
  return { code: share(sum.code), css: share(sum.css) }
}

/** One line per share over its limit. */
export function failures(byKind, limits) {
  const names = { code: 'code', css: 'CSS' }
  return Object.entries(limits)
    .filter(([kind, limit]) => byKind[kind].percent > limit)
    .map(
      ([kind, limit]) =>
        `${names[kind]} duplication ${byKind[kind].percent.toFixed(2)} % is over its limit of ${limit} %`,
    )
}

/** The `count` largest clones, one line each. */
export function largestClones(duplicates, count) {
  const at = (f) => `${f.name}:${f.start}-${f.end}`
  return [...duplicates]
    .sort((a, b) => b.lines - a.lines)
    .slice(0, count)
    .map((d) => `${d.lines} lines (${d.format}): ${at(d.firstFile)} = ${at(d.secondFile)}`)
}

function main() {
  if (process.argv.length > 2) {
    console.error(`Unexpected argument: ${process.argv[2]}`)
    process.exit(2)
  }
  const root = fileURLToPath(new URL('..', import.meta.url))
  const out = mkdtempSync(join(tmpdir(), 'gladoffice-jscpd-'))
  try {
    // its CLI, beside the CommonJS entry (dist/src/index.js; the package exports no bin path)
    const bin = join(
      dirname(createRequire(import.meta.url).resolve('jscpd')),
      '..',
      '..',
      'bin',
      'jscpd',
    )
    const run = spawnSync(
      process.execPath,
      [
        bin,
        '--config',
        '.jscpd.json',
        '--reporters',
        'json',
        '--output',
        out,
        '--silent',
        '--threshold',
        '100',
      ],
      { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] },
    )
    if (run.status !== 0) {
      console.error(`jscpd failed (exit ${run.status ?? run.signal})`)
      process.exit(1)
    }
    const report = JSON.parse(readFileSync(join(out, 'jscpd-report.json'), 'utf8'))
    const byKind = shares(report.statistics.formats)
    console.log(
      `Duplicated lines: code ${byKind.code.percent} % of ${byKind.code.lines} (limit ${LIMITS.code} %), ` +
        `CSS ${byKind.css.percent} % of ${byKind.css.lines} (limit ${LIMITS.css} %); ${report.duplicates.length} clones.`,
    )
    const over = failures(byKind, LIMITS)
    if (over.length) {
      for (const line of over) console.error(line)
      console.error('Largest clones (move the shared job into one helper; AGENTS.md):')
      for (const line of largestClones(report.duplicates, 20)) console.error(`  ${line}`)
      process.exit(1)
    }
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
