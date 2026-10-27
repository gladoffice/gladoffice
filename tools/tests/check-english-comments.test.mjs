// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

const script = fileURLToPath(new URL('../check-english-comments.mjs', import.meta.url))

test('the English guard permits original music titles but checks report prose', () => {
  const root = mkdtempSync(join(tmpdir(), 'music-report-'))
  try {
    execFileSync('git', ['init', '-q'], { cwd: root })
    const report = 'packages/music-library/reports/popularity.md'
    const path = join(root, report)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, '| classical-okano-momiji | Momiji 紅葉 | 39 | A familiar school song. |\n')
    execFileSync('git', ['add', report], { cwd: root })
    const check = () => spawnSync(process.execPath, [script], { cwd: root, encoding: 'utf8' })
    assert.equal(check().status, 0)
    writeFileSync(path, '| classical-okano-momiji | Momiji 紅葉 | 39 | 紅葉 |\n')
    const rejected = check()
    assert.equal(rejected.status, 1)
    assert.match(rejected.stderr, /Comments and documentation must be English-only/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
