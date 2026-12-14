// SPDX-License-Identifier: Apache-2.0
// docs/spec/quality.md, Code: Home-folder paths: no tracked file names a contributor's home folder.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, test } from 'node:test'

import { check, homePathsIn } from '../check-home-paths.mjs'

const roots = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

// a real-looking account, spelled so that this file does not fail the check itself
const KIM = 'kim'

test('a real account name is a problem, a placeholder in a test is not', () => {
  assert.deepEqual(homePathsIn(`see /home/${KIM}/projects/x/tmp/job`), [`/home/${KIM}`])
  assert.deepEqual(homePathsIn(`cd /Users/${KIM}/Documents`), [`/Users/${KIM}`])
  assert.deepEqual(homePathsIn("'/home/user/a.docx', '/Users/jane/b.pdf'"), [])
  assert.deepEqual(homePathsIn('../tmp/job and ~/.cache/e2e'), [])
})

test('check reads tracked files in the worktree, an untracked or binary file is not read', () => {
  const root = mkdtempSync(join(tmpdir(), 'home-paths-'))
  roots.push(root)
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { stdio: 'pipe' })
  git('init', '-q')
  writeFileSync(join(root, 'notes.md'), 'kept in ../tmp/job\n')
  writeFileSync(join(root, 'test.ts'), "const p = '/home/me/a.txt'\n")
  writeFileSync(join(root, 'blob.bin'), Buffer.from(`\0/home/${KIM}/x`))
  git('add', '.')
  writeFileSync(join(root, 'loose.md'), `/home/${KIM}/x\n`)
  assert.deepEqual(check(root), [])
  writeFileSync(join(root, 'notes.md'), `kept in /home/${KIM}/work/tmp/job\n`)
  assert.deepEqual(check(root), [`notes.md:1: /home/${KIM}`])
})
