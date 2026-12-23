// SPDX-License-Identifier: Apache-2.0
// docs/spec/agent-connector.md, the skill's version.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../check-skill-version.mjs', import.meta.url))

test('a changed description or body needs a version bump', () => {
  const root = mkdtempSync(join(tmpdir(), 'skill-version-'))
  try {
    const git = (...args) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: root })
    const status = (description, version, body) => {
      writeFileSync(
        join(root, 'skills/s/SKILL.md'),
        `---\nname: s\ndescription: ${description}\nmetadata:\n  version: ${version}\n---\n${body}\n`,
      )
      return spawnSync(process.execPath, [script], { cwd: root }).status
    }
    git('init', '-q')
    mkdirSync(join(root, 'skills/s'), { recursive: true })
    status('old', '1.0.0', 'body')
    git('add', '.')
    git('commit', '-qm', 'base')
    assert.equal(status('old', '1.0.0', 'body'), 0)
    assert.equal(status('new', '1.0.0', 'body'), 1)
    assert.equal(status('old', '1.0.0', 'other'), 1)
    assert.equal(status('new', '1.0.1', 'other'), 0)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
