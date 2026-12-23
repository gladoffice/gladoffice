// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs, {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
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
      workspaces: ['apps/*', 'packages/*'],
      scripts: {
        'test:affected': 'node tools/test-affected.mjs',
        'check:home-paths': 'echo ran-home-paths',
        'check:new-deps': 'echo ran-new-deps',
      },
    }),
  )
  write('.gitignore', 'node_modules\n.DS_Store\n')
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
  write('packages/leaf/suite.test.mjs', passing)
  if (config) write(`${dir}/vitest.config.mjs`, config)
  write(`${dir}/input.txt`, 'before')
  write('packages/leaf/input.txt', 'before')
  write('packages/other/input.txt', 'before')
  write('apps/.gitkeep', '')
  write('e2e/web/.gitkeep', '')
  for (const folder of ['corpus', 'packs'])
    mkdirSync(join(root, 'tools', folder), { recursive: true })
  for (const file of [
    'packs/snapshots.mjs',
    'packs/packs-lib.mjs',
    'packs/optional.mjs',
    'test-affected.mjs',
    'check-replacements.mjs',
    'test-green-cache.mjs',
    'corpus/corpus.mjs',
  ]) {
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
  write('packages/middle/input.txt', 'after')
  const cache = join(temp, 'store', 'greens.json')
  const env = { ...process.env, GLADOFFICE_TEST_CACHE: cache }
  return {
    root,
    env,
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
    run: (...flags) => runAffected(root, env, ...flags),
  }
}

function runAffected(cwd, env, ...flags) {
  const result = spawnSync(
    'bun',
    ['run', 'test:affected', '--', '--base', 'HEAD', '--run', '--cached', ...flags],
    { cwd, env, encoding: 'utf8' },
  )
  return { status: result.status, output: stripVTControlCharacters(result.stdout + result.stderr) }
}

test('an ignored locale entry reaches the extension suite', (t) => {
  const repo = checkout(
    t,
    `
    import { readdirSync, readFileSync } from 'node:fs'
    import { expect, it } from 'vitest'
    it('loads the locale messages', () => {
      for (const name of readdirSync('_locales'))
        expect(JSON.parse(readFileSync('_locales/' + name + '/messages.json'))).toEqual({})
    })
  `,
    'apps/extension',
  )
  repo.write('apps/extension/_locales/en/messages.json', '{}')
  const first = repo.run()
  assert.equal(first.status, 0, first.output)
  repo.write('apps/extension/_locales/.DS_Store', 'ignored')
  const second = repo.run()
  assert.notEqual(second.status, 0, second.output)
  assert.match(second.output, /\.DS_Store/)
})

test('changing the test environment reruns the suite', (t) => {
  const repo = checkout(
    t,
    `
    import { readFileSync } from 'node:fs'
    import { tmpdir } from 'node:os'
    import { join } from 'node:path'
    import { expect, it } from 'vitest'
    it('reads the configured fixture', () => {
      expect(readFileSync(join(tmpdir(), 'setting'), 'utf8')).toBe(process.env.GLADOFFICE_AI_FILL)
    })
  `,
  )
  for (const dir of ['first', 'second']) {
    repo.write(dir + '/setting', 'on')
    repo.env.TMPDIR = repo.env.TMP = repo.env.TEMP = join(repo.root, dir)
    repo.env.GLADOFFICE_AI_FILL = 'on'
    const result = repo.run()
    assert.equal(result.status, 0, result.output)
    assert.match(result.output, /Test Files\s+1 passed/)
  }
  repo.env.GLADOFFICE_AI_FILL = 'off'
  const changed = repo.run()
  assert.notEqual(changed.status, 0, changed.output)
  assert.match(changed.output, /expected 'on' to be 'off'/i)
})

test('the pin of the template data is part of the key, and data being edited has none', (t) => {
  const repo = checkout(t, passing, 'packages/templates')
  const pin = (pack) =>
    repo.write('packs.json', JSON.stringify({ snapshots: { templates: { pack, files: 0 } } }))
  const stamp = (text) => repo.write('.cache/snapshots/templates', text)
  const tracked = repo.key()
  pin('templates-1.tar.zst')
  assert.equal(repo.key(), null)
  stamp('templates-1.tar.zst')
  const first = repo.key()
  assert.ok(first && first !== tracked)
  pin('templates-2.tar.zst')
  stamp('templates-2.tar.zst')
  assert.notEqual(repo.key(), first)
  stamp('edit abc')
  assert.equal(repo.key(), null)
})

test('a large local file is hashed in chunks and matches its staged content', (t) => {
  const repo = checkout(t)
  const file = 'packages/sample/recording.raw'
  const before = repo.key()
  repo.write(file, Buffer.alloc(4 * 1024 * 1024 + 1, 0x7f))
  const reads = t.mock.method(fs, 'readFileSync')
  syncBuiltinESMExports()
  t.after(() => {
    reads.mock.restore()
    syncBuiltinESMExports()
  })
  const local = repo.key()
  assert.notEqual(local, before)
  assert.ok(!reads.mock.calls.some((call) => call.arguments[0] === join(repo.root, file)))
  repo.git('add', file)
  assert.equal(repo.key(), local)
})

test('an invalid or unreadable cache warns once and runs the checks', (t) => {
  const repo = checkout(t)
  repo.write('packages/leaf/package.json', '{"name":"leaf","scripts":{"test":"vitest run"}}')
  mkdirSync(dirname(repo.cache))
  for (const contents of ['', 'null', '[]', '{"packages/sample":{"key":1}}', undefined]) {
    if (contents === undefined) {
      rmSync(repo.cache)
      mkdirSync(repo.cache)
    } else writeFileSync(repo.cache, contents)
    const result = repo.run()
    assert.equal(result.status, 0, result.output)
    assert.equal(result.output.match(/Test Files\s+1 passed/g)?.length, 2, result.output)
    assert.equal(
      result.output.split('\n').filter((line) => line.includes(repo.cache)).length,
      1,
      result.output,
    )
    if (contents !== undefined) assert.equal(readFileSync(repo.cache, 'utf8'), contents)
  }
})

test("a linked worktree reuses the main checkout's default cache", (t) => {
  const repo = checkout(t)
  delete repo.env.GLADOFFICE_TEST_CACHE
  const linked = join(dirname(repo.root), 'worktrees', 'linked')
  repo.git('worktree', 'add', '-q', '--detach', linked, 'HEAD')
  symlinkSync(join(source, 'node_modules'), join(linked, 'node_modules'), 'junction')
  writeFileSync(join(linked, 'packages/middle/input.txt'), 'after')
  const first = repo.run()
  assert.equal(first.status, 0, first.output)
  const cache = join(dirname(repo.root), 'tmp/test-green-cache.json')
  const record = JSON.parse(readFileSync(cache, 'utf8'))['packages/sample']
  const hit = runAffected(linked, repo.env)
  assert.equal(hit.status, 0, hit.output)
  assert.ok(hit.output.includes(`skipped (green at ${record.time})`), hit.output)
})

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

test('a dependency patch, a test helper or a shared fixture invalidates every suite', (t) => {
  const repo = checkout(t)
  for (const path of [
    'patches/a@1.patch',
    'tools/testing/perf-gate.mjs',
    'fixtures/sheets/a.xlsx',
  ]) {
    const previous = repo.key()
    repo.write(path, 'changed')
    assert.notEqual(repo.key(), previous, path)
  }
})

test('a run with a changed root file fails and says what is left to run', (t) => {
  const repo = checkout(t)
  assert.equal(repo.run().status, 0)
  repo.write('bun.lock', 'changed')
  const { status, output } = repo.run()
  assert.notEqual(status, 0)
  assert.match(output, /bun\.lock.*not run here/s)
})

test('a tracked file a suite reads outside its workspace invalidates it', (t) => {
  for (const [dir, file] of [
    ['packages/audio-core', 'e2e/fixtures/conversion-matrix/viewers/tone.mp3'],
    ['packages/audio-core', 'docs/format/gladaudio.md'],
    ['packages/viewer-video', 'e2e/fixtures/conversion-matrix/viewers/clip.mp4'],
  ]) {
    const repo = checkout(t, passing, dir)
    repo.write(file, 'first sample')
    repo.git('add', file)
    const first = repo.key()
    repo.write(file, 'second sample')
    assert.notEqual(repo.key(), first, file)
  }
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

test('Vitest picks up an ignored test after a cached pass', (t) => {
  const repo = checkout(t)
  repo.write('packages/sample/.gitignore', '_scratch-*\n')
  const first = repo.run()
  assert.equal(first.status, 0, first.output)
  repo.write('packages/sample/tests/_scratch-local.test.ts', passing.replace('toBe(4)', 'toBe(5)'))
  const changed = repo.run()
  assert.notEqual(changed.status, 0, changed.output)
  assert.match(changed.output, /expected 4 to be 5/i)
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
    [passing, 'packages/bridge-protocol', []],
    [passing, 'packages/pptx-ops', []],
    [passing, 'packages/cutout', []],
  ]) {
    const repo = checkout(t, suite, dir, config)
    const result = repo.run(...flags)
    assert.equal(result.status, 0, result.output)
    assert.equal(existsSync(repo.cache), false, result.output)
  }
})
