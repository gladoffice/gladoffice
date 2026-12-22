// SPDX-License-Identifier: Apache-2.0
// The repository's growth limit (docs/spec/architecture.md, Large files outside git).
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../check-repo-growth.mjs', import.meta.url))

/** a repository with one commit on `next`, and work on another branch */
function repo(t, files = { 'README.md': 'x' }) {
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-growth-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], {
      cwd: root,
      encoding: 'utf8',
    }).trim()
  const commit = (changed, message = 'files') => {
    for (const [rel, body] of Object.entries(changed)) {
      mkdirSync(dirname(join(root, rel)), { recursive: true })
      writeFileSync(join(root, rel), body)
    }
    git('add', '-A')
    git('commit', '-q', '-m', message)
  }
  git('init', '-q', '-b', 'next')
  commit(files)
  git('checkout', '-q', '-b', 'work')
  const check = (...args) =>
    spawnSync(process.execPath, [script, ...args], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, FORMAT_BASE_REF: '' },
    })
  return { git, commit, check }
}
/** bytes no compression makes smaller */
const noise = (mb) => randomBytes(mb * 1e6)

test('a small change passes, and one new file over 1 MB does not', (t) => {
  const { commit, check } = repo(t)
  commit({ 'a.txt': 'a' })
  const small = check()
  assert.equal(small.status, 0, small.stderr)
  commit({ 'docs/big.bin': noise(1.2) })
  const big = check()
  assert.equal(big.status, 1)
  assert.match(big.stderr, /docs\/big\.bin.*1\.2 MB/)
  assert.match(big.stderr, /Repo-growth:/)
})

test('many small files over 3 MB together do not pass, even when a later commit deletes them', (t) => {
  const { git, commit, check } = repo(t)
  commit(Object.fromEntries(Array.from({ length: 4 }, (_, i) => [`f${i}.bin`, noise(0.9)])))
  git('rm', '-q', 'f0.bin', 'f1.bin', 'f2.bin', 'f3.bin')
  git('commit', '-q', '-m', 'gone')
  const result = check()
  assert.equal(result.status, 1)
  assert.match(result.stderr, /3\.6 MB/)
})

test('a changed line of a large file counts as its delta', (t) => {
  const pins = Object.fromEntries(
    Array.from({ length: 60_000 }, (_, i) => [`f${i}`, noise(0.00006).toString('hex')]),
  )
  const lock = (more) => JSON.stringify({ files: { ...pins, ...more } }, null, 1)
  const { commit, check } = repo(t, { 'packs.json': lock() })
  commit({ 'packs.json': lock({ more: 'one line' }) })
  const result = check()
  assert.equal(result.status, 0, result.stderr)
})

test('a Repo-growth trailer with a number and a reason raises both limits', (t) => {
  const { commit, check } = repo(t)
  commit({ 'big.bin': noise(4) }, 'Add it\n\nRepo-growth: 5')
  assert.equal(check().status, 1)
  commit({ 'a.txt': 'a' }, 'Say why\n\nRepo-growth: 5 test recordings')
  const result = check()
  assert.equal(result.status, 0, result.stderr)
  commit({ 'more.bin': noise(2) })
  assert.equal(check().status, 1)
})

test('data still in git does not count, and does once it is pinned', (t) => {
  const { commit, check } = repo(t)
  commit({ 'packages/templates/templates/a.json': noise(4) })
  assert.equal(check().status, 0)
  commit({ 'packs.json': JSON.stringify({ snapshots: { templates: { pack: 'a' } } }) })
  assert.match(check().stderr, /templates\/a\.json/)
})

test('a first push or a base that is gone is skipped, and --base chooses the base', (t) => {
  const { git, commit, check } = repo(t)
  commit({ 'big.bin': noise(4) })
  const head = git('rev-parse', 'HEAD')
  commit({ 'a.txt': 'a' })
  assert.equal(check().status, 1)
  assert.equal(check('--base', head).status, 0)
  for (const base of ['0'.repeat(40), 'no-such-ref']) {
    const result = check('--base', base)
    assert.equal(result.status, 0)
    assert.match(result.stdout, /not checked/)
  }
})
