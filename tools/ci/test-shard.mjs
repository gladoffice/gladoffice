#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * One shard of `bun run test:all` (docs/testing/ci.md, Push tier): the push tier's unit
 * tests run in parallel jobs, each taking a share of test:all's commands, so that list in
 * the root package.json stays the only one.
 *
 *   node tools/ci/test-shard.mjs <index>/<total> [--list]
 *
 * The commands are spread by their measured durations (WEIGHTS), heaviest first onto the
 * lightest shard, so every run gives the same split. Runs the shard's commands one after
 * another (all of them, also after a failure), prints the failed ones, and exits 1 if any
 * failed. --list prints the commands without running them.
 */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const ZH_TW = 'node tools/zh-tw.mjs'

/**
 * Seconds a command took on a 20-thread machine (vitest's Duration, 2026-11-14 and
 * 2026-11-17); a command not listed counts 5. Only the balance depends on them.
 */
export const WEIGHTS = {
  'bun run --filter @gladoffice/templates test': 412,
  'bun run --filter @gladoffice/html2docx test': 196,
  'bun run --filter @gladoffice/docs test': 194,
  'bun run test:web:unit': 170,
  'bun run --filter @gladoffice/sheets test': 103,
  'bun run --filter gladoffice test': 81,
  'bun run --filter @gladoffice/docx-engine test': 66,
  'bun run --filter @gladoffice/pptx-engine test': 58,
  'bun run --filter @gladoffice/stylepick test': 58,
  'bun run --filter @gladoffice/artboard test': 54,
  'bun run --filter @gladoffice/music-library test': 50,
  'bun run --filter @gladoffice/pdf test': 46,
  'bun run --filter @gladoffice/pptx-artboard test': 42,
  'bun run --filter @gladoffice/styles-site test': 27,
  'bun run --filter @gladoffice/pptx-render test': 22,
  'bun run --filter @gladoffice/pdf2docx test': 21,
  'bun run --filter @gladoffice/docs-core test': 19,
  'bun run --filter @gladoffice/music test': 16,
  'bun run --filter @gladoffice/svg test': 16,
  'bun run --filter @gladoffice/music-core test': 15,
  'bun run --filter @gladoffice/image-editor test': 11,
  'bun run --filter @gladoffice/file-parse test': 11,
}

/** test:all's commands, without the zh-TW generation the setup runs once */
export function testCommands(script) {
  return script
    .split('&&')
    .map((command) => command.trim())
    .filter((command) => command && command !== ZH_TW)
}

/** The commands of shard `index` (1-based) of `total`, in test:all's order. */
export function shard(commands, index, total) {
  if (!(Number.isInteger(index) && Number.isInteger(total) && index >= 1 && index <= total))
    throw new Error(`No shard ${index}/${total}`)
  const weight = (command) => WEIGHTS[command] ?? 5
  const order = [...new Set(commands)].sort((a, b) => weight(b) - weight(a) || a.localeCompare(b))
  const loads = Array(total).fill(0)
  const mine = new Set()
  for (const command of order) {
    const lightest = loads.indexOf(Math.min(...loads))
    loads[lightest] += weight(command)
    if (lightest === index - 1) mine.add(command)
  }
  return commands.filter((command) => mine.has(command))
}

function main(argv) {
  const [index, total] = (argv.find((arg) => /^\d+\/\d+$/.test(arg)) ?? '').split('/').map(Number)
  if (!index) {
    console.error('Usage: node tools/ci/test-shard.mjs <index>/<total> [--list]')
    return 2
  }
  const pkg = JSON.parse(readFileSync(new URL('package.json', `file://${root}`), 'utf8'))
  const mine = shard(testCommands(pkg.scripts['test:all']), index, total)
  if (argv.includes('--list')) {
    for (const command of mine) console.log(command)
    return 0
  }
  const failed = []
  for (const command of [ZH_TW, ...mine]) {
    console.log(`\n$ ${command}`)
    const result = spawnSync(command, { cwd: root, stdio: 'inherit', shell: true })
    if (result.status !== 0) failed.push(command)
  }
  if (failed.length) console.error(`\nFailed in shard ${index}/${total}:\n  ${failed.join('\n  ')}`)
  return failed.length ? 1 : 0
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  process.exit(main(process.argv.slice(2)))
