// SPDX-License-Identifier: Apache-2.0
// docs/spec/quality.md, Tests: a test or tool that makes a folder in the OS temp dir removes
// it again. Leaked site builds (thousands of files each) once filled the temp file system's
// inodes and stopped every test run on the machine.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../..', import.meta.url))
const SOURCE = /\.(ts|tsx|mts|cts|js|mjs|cjs)$/
const MAKES_TEMP = /\bmkdtemp(Sync)?\(|mkdirSync\(\s*join\(\s*(os\.)?tmpdir\(\)/
const REMOVES = /\brm(Sync)?\(|\brmdir(Sync)?\(/

/** Tracked files that make a folder in the OS temp dir and never remove anything. */
function leakingFiles(files, read) {
  return files.filter((file) => {
    const text = read(file)
    return MAKES_TEMP.test(text) && !REMOVES.test(text)
  })
}

/** Whether a package's test runs in a temp folder that its Vitest setup removes. */
function inRemovedFolder(file) {
  const config = join(root, file.replace(/\/tests\/.*/, ''), 'vitest.config.ts')
  return (
    file.includes('/tests/') &&
    existsSync(config) &&
    readFileSync(config, 'utf8').includes('tools/vitest-temp.mjs')
  )
}

test('a file that makes a temp folder also removes one', () => {
  assert.deepEqual(
    leakingFiles(['a.test.ts', 'b.test.ts', 'c.mjs'], (f) =>
      f === 'a.test.ts'
        ? "const d = mkdtempSync(join(tmpdir(), 'x-'))"
        : f === 'b.test.ts'
          ? "const d = mkdtempSync(join(tmpdir(), 'x-')); afterAll(() => rmSync(d, { recursive: true }))"
          : "const d = await mkdtemp(join(tmpdir(), 'x-')); try {} finally { await rm(d, { recursive: true }) }",
    ),
    ['a.test.ts'],
  )
})

test('every test and tool that makes a temp folder removes it', () => {
  // the tracked files that name a temp folder at all; the full file list overflows a pipe
  const files = execFileSync(
    'git',
    ['grep', '-lE', 'mkdtemp|tmpdir', '--', 'apps', 'packages', 'tools', 'e2e'],
    { cwd: root, encoding: 'utf8' },
  )
    .split('\n')
    .filter((f) => SOURCE.test(f) && !inRemovedFolder(f))
  assert.deepEqual(
    leakingFiles(files, (f) => readFileSync(join(root, f), 'utf8')),
    [],
    'remove each temp folder on the exact path made (afterAll, onTestFinished or try/finally)',
  )
})
