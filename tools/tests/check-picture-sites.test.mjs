// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../check-picture-sites.mjs', import.meta.url))

function repo(t, initial = {}) {
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-picture-sites-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const dir = join(root, 'packages', 'templates', 'assets')
  mkdirSync(dir, { recursive: true })
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], {
      cwd: root,
    })
  const write = (assets) =>
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ version: 1, assets }))
  const commit = (assets) => {
    write(assets)
    git('add', 'packages/templates/assets/manifest.json')
    git('commit', '-qm', 'Update pictures')
  }
  git('init', '-q', '-b', 'work')
  commit(initial)
  git('branch', 'next')
  const check = (args = [], envBase = '') =>
    spawnSync(process.execPath, [script, ...args], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, FORMAT_BASE_REF: envBase },
    })
  return { git, write, commit, check }
}

test('fails a new picture named for a closed site', (t) => {
  const { commit, check } = repo(t)
  commit({ 'fern.webp': {}, 'img1-iris.webp': {} })
  const result = check()
  assert.equal(result.status, 1)
  assert.match(result.stderr, /fern\.webp.*img0.*img2-fern\.webp/)
  assert.match(result.stderr, /img1-iris\.webp.*img1.*img2-iris\.webp/)
  assert.match(result.stderr, /tools\/images\/move-to-site\.mjs .*--map .*--write/)
})

test('accepts new pictures on the open site and later ones', (t) => {
  const { commit, check } = repo(t)
  commit({ 'img2-fern.webp': {}, 'img3-iris.webp': {} })
  const result = check()
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /2 new/)
})

test('a changed or removed record is not a new picture', (t) => {
  const { commit, check } = repo(t, { 'fern.webp': { width: 20 }, 'img1-iris.webp': {} })
  commit({ 'fern.webp': { width: 40 } })
  const result = check()
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /0 new/)
})

test('an uncommitted new picture counts too', (t) => {
  const { write, check } = repo(t)
  write({ 'fern.webp': {} })
  const result = check()
  assert.equal(result.status, 1)
  assert.match(result.stderr, /fern\.webp.*img0/)
})

test('an unresolvable base compares with HEAD and says so', (t) => {
  const { commit, write, check } = repo(t)
  commit({ 'fern.webp': {} })
  write({ 'fern.webp': {}, 'iris.webp': {} })
  const result = check(['--base', 'rewritten-base'])
  assert.equal(result.status, 1)
  assert.match(result.stderr, /rewritten-base.*HEAD/)
  assert.match(result.stderr, /iris\.webp.*img0/)
  assert.doesNotMatch(result.stderr, /fern\.webp/)
})

test('--previous compares with that manifest, once the data has left git', (t) => {
  const { git, write, check } = repo(t, { 'fern.webp': {} })
  const old = join(mkdtempSync(join(tmpdir(), 'gladoffice-picture-sites-')), 'old.json')
  t.after(() => rmSync(join(old, '..'), { recursive: true, force: true }))
  writeFileSync(old, JSON.stringify({ version: 1, assets: { 'fern.webp': {} } }))
  git('rm', '-q', '--cached', 'packages/templates/assets/manifest.json')
  git('commit', '-qm', 'Data leaves git')
  git('branch', '-f', 'next')
  write({ 'fern.webp': {}, 'iris.webp': {} })
  const plain = check()
  assert.equal(plain.status, 0, plain.stderr)
  assert.match(plain.stdout, /not in git.*assets:pack/)
  const result = check(['--previous', old])
  assert.equal(result.status, 1)
  assert.match(result.stderr, /iris\.webp.*img0/)
  assert.doesNotMatch(result.stderr, /fern\.webp/)
})

test('--base and FORMAT_BASE_REF choose the base', (t) => {
  const { git, commit, check } = repo(t)
  commit({ 'fern.webp': {} })
  git('branch', 'main')
  assert.equal(check().status, 1) // next wins over main
  assert.equal(check([], 'main').status, 0)
  assert.equal(check(['--base', 'next'], 'main').status, 1)
  assert.equal(check(['--base', 'main'], 'next').status, 0)
  assert.equal(check([], '0'.repeat(40)).status, 0) // first push, only local additions
  git('branch', '-m', 'next', 'before-pictures')
  assert.equal(check().status, 0) // main is the remaining default
})
