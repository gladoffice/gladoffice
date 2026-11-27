// SPDX-License-Identifier: Apache-2.0
// docs/spec/quality.md, Type checking and lint: `format:check` runs Prettier on the files a
// change touches, measured from the merge base with `next`, committed or not.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const tool = join(root, 'tools', 'format-changed.mjs')
const clean = 'export const a = 1\n'
const messy = 'export const  b = {x:1,\n   y:2}\n'

function git(cwd, ...args) {
  const run = spawnSync('git', args, { cwd, encoding: 'utf8' })
  assert.equal(run.status, 0, run.stderr)
}

function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'format-changed-'))
  git(dir, 'init', '-q', '-b', 'next')
  git(dir, 'config', 'user.email', 'test@example.invalid')
  git(dir, 'config', 'user.name', 'Test')
  copyFileSync(join(root, '.prettierrc.json'), join(dir, '.prettierrc.json'))
  symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'), 'dir')
  writeFileSync(join(dir, '.gitignore'), 'node_modules\n')
  writeFileSync(join(dir, 'old.ts'), messy) // unformatted, but already on next: not this change's
  git(dir, 'add', '.')
  git(dir, 'commit', '-q', '-m', 'base')
  git(dir, 'switch', '-q', '-c', 'work')
  return dir
}

const check = (cwd, env = {}) =>
  spawnSync(process.execPath, [tool, '--check'], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, FORMAT_BASE_REF: '', ...env },
  })

test('a committed unformatted file is checked against the default base', () => {
  const dir = repo()
  try {
    writeFileSync(join(dir, 'new.ts'), messy)
    git(dir, 'add', 'new.ts')
    git(dir, 'commit', '-q', '-m', 'unformatted')
    const run = check(dir)
    assert.notEqual(run.status, 0)
    assert.match(run.stdout + run.stderr, /new\.ts/)
    assert.doesNotMatch(run.stdout + run.stderr, /old\.ts/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a formatted change passes, and so does an unformatted file the change does not touch', () => {
  const dir = repo()
  try {
    writeFileSync(join(dir, 'new.ts'), clean)
    git(dir, 'add', 'new.ts')
    git(dir, 'commit', '-q', '-m', 'formatted')
    const run = check(dir)
    assert.equal(run.status, 0, run.stdout + run.stderr)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
