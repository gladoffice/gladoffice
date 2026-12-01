// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { stripVTControlCharacters } from 'node:util'
import { readWorkspaces } from '../test-affected.mjs'
import { workspaceKey } from '../test-green-cache.mjs'

const source = fileURLToPath(new URL('../..', import.meta.url))
const passing = "import { it, expect } from 'vitest'\nit('works', () => expect(2 + 2).toBe(4))\n"

function checkout(t, suite = passing, dir = 'packages/sample', config) {
  const temp = mkdtempSync(join(tmpdir(), 'test-green-cache-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const root = join(temp, 'repo')
  const write = (file, content) => {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), content)
  }
  write(
    'package.json',
    JSON.stringify({
      name: 'root',
      private: true,
      workspaces: ['packages/*'],
      scripts: { 'test:affected': 'node tools/test-affected.mjs' },
    }),
  )
  write('.gitignore', 'node_modules\n')
  write('bun.lock', 'lock')
  for (const [folder, name, deps] of [
    [dir, 'sample', { middle: '*' }],
    ['packages/middle', 'middle', { leaf: '*' }],
    ['packages/leaf', 'leaf', {}],
    ['packages/other', 'other', {}],
  ]) {
    write(
      `${folder}/package.json`,
      JSON.stringify({
        name,
        dependencies: deps,
        scripts: name === 'sample' ? { test: 'vitest run', typecheck: 'echo ran-typecheck' } : {},
      }),
    )
  }
  write(`${dir}/suite.test.mjs`, suite)
  if (config) write(`${dir}/vitest.config.mjs`, config)
  write(`${dir}/input.txt`, 'before')
  write('packages/leaf/input.txt', 'before')
  write('packages/other/input.txt', 'before')
  for (const folder of ['apps', 'e2e/web', 'tools'])
    mkdirSync(join(root, folder), { recursive: true })
  for (const file of ['test-affected.mjs', 'test-green-cache.mjs']) {
    copyFileSync(join(source, 'tools', file), join(root, 'tools', file))
  }
  symlinkSync(join(source, 'node_modules'), join(root, 'node_modules'), 'junction')
  const git = (...args) => execFileSync('git', args, { cwd: root })
  git('init', '-q')
  git('add', '.')
  git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    '-c',
    'core.hooksPath=',
    'commit',
    '-qm',
    'base',
  )
  write(`${dir}/input.txt`, 'after')
  const cache = join(temp, 'store', 'greens.json')
  return {
    write,
    git,
    cache,
    key: () => {
      const workspaces = readWorkspaces(root)
      return workspaceKey(
        root,
        workspaces.find((w) => w.dir === dir),
        workspaces,
      )
    },
    run: (...flags) => {
      const result = spawnSync(
        'bun',
        ['run', 'test:affected', '--', '--base', 'HEAD', '--run', '--cached', ...flags],
        {
          cwd: root,
          encoding: 'utf8',
          env: { ...process.env, GLADOFFICE_TEST_CACHE: cache },
        },
      )
      return {
        status: result.status,
        output: stripVTControlCharacters(result.stdout + result.stderr),
      }
    },
  }
}

test('a transitive dependency edit changes the key', (t) => {
  const repo = checkout(t)
  const before = repo.key()
  repo.write('packages/leaf/input.txt', 'after')
  const dirty = repo.key()
  assert.notEqual(dirty, before)
  repo.git('add', 'packages/leaf/input.txt')
  assert.equal(repo.key(), dirty)
  repo.write('packages/leaf/new file.txt', 'new')
  assert.notEqual(repo.key(), dirty)
  repo.git('rm', '-f', 'packages/leaf/input.txt')
  const deleted = repo.key()
  repo.write('packages/leaf/input.txt', 'after')
  assert.notEqual(repo.key(), deleted)
})

test('an unrelated workspace edit preserves the key', (t) => {
  const repo = checkout(t)
  const before = repo.key()
  repo.write('packages/other/input.txt', 'after')
  assert.equal(repo.key(), before)
  for (const path of ['bun.lock', 'vitest.config.ts', 'tsconfig.tools.json']) {
    const previous = repo.key()
    repo.write(path, 'changed')
    assert.notEqual(repo.key(), previous, path)
  }
})

test('a tracked fixture outside the workspace invalidates its suite', (t) => {
  const repo = checkout(t, passing, 'packages/audio-core')
  const fixture = 'e2e/fixtures/conversion-matrix/viewers/tone.mp3'
  repo.write(fixture, 'first sample')
  repo.git('add', fixture)
  const first = repo.key()
  repo.write(fixture, 'second sample')
  assert.notEqual(repo.key(), first)
})

test('a packed font manifest invalidates a consumer even when Git ignores it', (t) => {
  const repo = checkout(t)
  repo.write('packages/fonts/package.json', '{"name":"fonts"}')
  repo.write('packages/leaf/package.json', '{"name":"leaf","dependencies":{"fonts":"*"}}')
  repo.write('packages/fonts/.gitignore', 'hosted/\n')
  const before = repo.key()
  repo.write('packages/fonts/hosted/manifest.json', '{"families":{}}')
  assert.notEqual(repo.key(), before)
})

test('a failed suite leaves no green record', (t) => {
  const repo = checkout(t, passing.replace('toBe(4)', 'toBe(5)'))
  const result = repo.run()
  assert.notEqual(result.status, 0)
  assert.match(result.output, /expected 4 to be 5/i)
  assert.equal(existsSync(repo.cache), false)
})

test('--no-cache runs a suite with a matching green record', (t) => {
  const repo = checkout(t)
  const first = repo.run()
  assert.equal(first.status, 0, first.output)
  const record = JSON.parse(readFileSync(repo.cache, 'utf8'))['packages/sample']
  assert.equal(record.key, repo.key())
  const hit = repo.run()
  assert.equal(hit.status, 0, hit.output)
  assert.ok(hit.output.includes(`skipped (green at ${record.time})`), hit.output)
  assert.doesNotMatch(hit.output, /Test Files/)
  assert.match(hit.output, /ran-typecheck/)
  const forced = repo.run('--no-cache')
  assert.equal(forced.status, 0, forced.output)
  assert.match(forced.output, /Test Files\s+1 passed/)
})

test('a suite that edits an input while running leaves no green record', (t) => {
  const suite =
    passing +
    "import { writeFileSync } from 'node:fs'\nwriteFileSync('input.txt', 'changed during test')"
  const repo = checkout(t, suite)
  const result = repo.run()
  assert.equal(result.status, 0, result.output)
  assert.equal(existsSync(repo.cache), false)
})

test('partial, retried and external-input suites never record a green', (t) => {
  for (const [suite, dir, flags, config] of [
    [passing + "it.skip('unfinished', () => {})", 'packages/sample', []],
    [
      "import { it, expect } from 'vitest'\nlet n = 0\nit('flaky', { retry: 1 }, () => expect(++n).toBe(2))",
      'packages/sample',
      [],
    ],
    [passing, 'packages/sample', [], 'export default { test: { bail: 1 } }'],
    [passing, 'packages/sample', ['--bail', '1']],
    [passing, 'packages/sample', ['--max-failures=1']],
    [passing, 'packages/trace-wasm', []],
  ]) {
    const repo = checkout(t, suite, dir, config)
    const result = repo.run(...flags)
    assert.equal(result.status, 0, result.output)
    assert.equal(existsSync(repo.cache), false, result.output)
  }
})
