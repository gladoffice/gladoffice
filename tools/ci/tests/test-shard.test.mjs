// SPDX-License-Identifier: Apache-2.0
// The push tier's unit-test shards (tools/ci/test-shard.mjs; docs/testing/ci.md, Push tier).
import assert from 'node:assert/strict'
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  LOAD_SENSITIVE,
  MANUAL,
  NEEDS_BASELINES,
  NEEDS_SERVERS,
} from '../../../e2e/web/ci-specs.ts'
import {
  rerunFailedFiles,
  runCommand,
  shard,
  testCommands,
  weightOf,
  WEIGHTS,
} from '../test-shard.mjs'
import { addSeconds, e2eShard, specFiles } from '../e2e-shard.mjs'

const pkg = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'))
const commands = testCommands(pkg.scripts['test:all'], pkg.scripts)
const ci = readFileSync(new URL('../../../.github/workflows/ci.yml', import.meta.url), 'utf8')

test("a root script that is a chain runs as its parts, so a flaky part's retry never stands for the rest", () => {
  const scripts = {
    unit: 'node tools/zh-tw.mjs && bun run --filter a test && bun run inner',
    inner: 'bun run --filter b test && node --test x.test.mjs',
    single: 'vitest run',
  }
  assert.deepEqual(testCommands('bun run unit && bun run single', scripts), [
    'bun run --filter a test',
    'bun run --filter b test',
    'node --test x.test.mjs',
    'bun run single',
  ])
  assert.ok(!commands.includes('bun run test:web:unit'))
  assert.ok(commands.includes('bun run --filter @gladoffice/web test'))
  assert.ok(commands.some((command) => command.startsWith('node --test ')))
})

const root = fileURLToPath(new URL('../../../', import.meta.url))
/** every workspace's scripts, by its name */
const workspaces = new Map()
for (const parent of ['apps', 'packages'])
  for (const name of readdirSync(join(root, parent))) {
    const file = join(root, parent, name, 'package.json')
    if (!existsSync(file)) continue
    const { name: id, scripts = {} } = JSON.parse(readFileSync(file, 'utf8'))
    workspaces.set(id, scripts)
  }

// CI runs these two lists and nothing else of the kind (2026-12-22: three suites and five
// typechecks were in neither)
test('every workspace with tests or a typecheck is in test:all or typecheck:all', () => {
  // test:electron is the desktop app's vitest suite; the rest of its `test` is Rust
  const instead = { '@gladoffice/desktop test': '@gladoffice/desktop test:electron' }
  const typechecks = testCommands(pkg.scripts['typecheck:all'], pkg.scripts)
  const missing = [...workspaces].flatMap(([id, scripts]) =>
    Object.entries({ test: commands, typecheck: typechecks })
      .filter(([script]) => scripts[script])
      .map(([script, list]) => [instead[`${id} ${script}`] ?? `${id} ${script}`, list])
      .filter(([run, list]) => !list.includes(`bun run --filter ${run}`))
      .map(([run]) => run),
  )
  assert.deepEqual(missing, [])
})

test('every test file of the tools is in a root script', () => {
  const scripts = Object.values(pkg.scripts).join(' ').split(' ')
  const files = readdirSync(join(root, 'tools'), { recursive: true })
    .map((file) => `tools/${String(file).replaceAll('\\', '/')}`)
    .filter((file) => file.endsWith('.test.mjs') && !file.includes('/node_modules/'))
  assert.ok(files.length > 80)
  assert.deepEqual(
    files.filter((file) => !scripts.includes(file)),
    [],
  )
})

// a passed retry of vitest's failed files passes the whole command: a step after vitest would
// then never have run (2026-12-20: 973 tests in two green runs)
test('in every command of test:all vitest is the last step', () => {
  /** a script's steps in order, the scripts it runs (with their pre and post scripts) opened */
  const steps = (script, scripts) =>
    script
      .split(/[;&|\n]+/)
      .map((step) => step.trim())
      .filter(Boolean)
      .flatMap((step) => {
        if (!/^(bun|npm) run /.test(step)) return [step]
        const [, workspace, name] = step.match(/^bun run (?:--filter (\S+) )?([\w:-]+)$/) ?? []
        const own = workspace ? workspaces.get(workspace) : scripts
        assert.ok(own?.[name], `a step this test cannot open: ${step}`)
        return [`pre${name}`, name, `post${name}`]
          .filter((key) => own[key])
          .flatMap((key) => steps(own[key], own))
      })
  for (const command of commands) {
    const all = steps(command, pkg.scripts)
    const at = all.findIndex((step) => /\bvitest\b/.test(step))
    if (at >= 0) assert.equal(at, all.length - 1, `${command}: ${all.join(' && ')}`)
  }
})

test('the shards run every command of test:all once, and nothing else', () => {
  assert.ok(commands.length > 40)
  assert.ok(!commands.includes('node tools/zh-tw.mjs'))
  for (const total of [1, 2, 4, 7]) {
    const all = []
    for (let index = 1; index <= total; index++) {
      const part = shard(commands, index, total)
      assert.ok(part.length > 0, `${index}/${total}`)
      all.push(...part)
    }
    assert.deepEqual([...all].sort(), [...commands].sort(), `${total} shards`)
  }
})

const times = JSON.parse(readFileSync(new URL('../e2e-times.json', import.meta.url), 'utf8'))

test('the browser shards run every spec file of their set once, also one without a measured time', () => {
  const all = specFiles()
  const files = specFiles('full')
  assert.ok(files.length > 400)
  // what the set leaves out is what e2e/web/ci-specs.ts lists, no more
  assert.deepEqual(
    all.filter((file) => !files.includes(file)),
    [...NEEDS_SERVERS, ...NEEDS_BASELINES, ...LOAD_SENSITIVE, ...MANUAL].sort(),
  )
  assert.ok(!specFiles('push').some((file) => file.endsWith('.nightly.spec.ts')))
  for (const [system, browser, total] of [
    ['linux', 'chromium', 6],
    ['linux', 'firefox', 8],
    ['linux', 'webkit', 10],
    ['windows', 'chromium', 8],
    // not measured: as on Linux
    ['macos', 'webkit', 8],
  ]) {
    const more = [...files, 'new.spec.ts']
    const parts = [...Array(total).keys()].map((i) =>
      e2eShard(more, times, system, browser, i + 1, total),
    )
    assert.deepEqual(parts.flat().sort(), more.sort(), `${system} ${browser}`)
    // Linux's columns are measured, so its shards are even: within a tenth
    if (system !== 'linux') continue
    const column = times.columns.indexOf(`${system}-${browser}`)
    const loads = parts.map((part) =>
      part.reduce((sum, file) => sum + (times.seconds[file]?.[column] ?? 30), 0),
    )
    assert.ok(Math.max(...loads) < Math.min(...loads) * 1.1, `${browser}: ${loads}`)
  }
  assert.throws(() => e2eShard(['a.spec.ts'], times, 'linux', 'webkit', 2, 2), /is empty/)
  assert.throws(() => e2eShard(files, times, 'linux', 'webkit', NaN, 8), /No shard/)
})

test("the measured times are each file's last attempts, a Windows path among them", () => {
  const spec = (file, ...durations) => ({
    file,
    tests: [{ results: durations.map((duration) => ({ duration })) }],
  })
  const report = {
    suites: [
      { specs: [spec('a.spec.ts', 9000, 2000)], suites: [{ specs: [spec('a.spec.ts', 500)] }] },
      { specs: [spec('../D:\\a\\r\\e2e\\web\\b.spec.ts', 1000), spec('c.spec.ts')] },
    ],
  }
  assert.deepEqual(addSeconds(report), { 'a.spec.ts': 2.5, 'b.spec.ts': 1, 'c.spec.ts': 0 })
})

test('the shards are balanced by the measured weights and the same on every run', () => {
  const total = 4
  const load = (part) => part.reduce((sum, c) => sum + weightOf(c), 0)
  const loads = [1, 2, 3, 4].map((i) => load(shard(commands, i, total)))
  const heaviest = Math.max(...commands.map(weightOf))
  // no shard carries more than the heaviest command plus the even share
  const even = loads.reduce((a, b) => a + b, 0) / total
  for (const value of loads) assert.ok(value <= Math.max(heaviest, even) + heaviest / 2, loads)
  // the split depends on the commands, not their order
  assert.deepEqual(
    [...shard(commands, 2, total)].sort(),
    [...shard([...commands].reverse(), 2, total)].sort(),
  )
})

test('every weighed command is still in test:all', () => {
  const weighed = new Set(commands.map((c) => (c.startsWith('node --test ') ? 'node --test' : c)))
  for (const command of Object.keys(WEIGHTS)) assert.ok(weighed.has(command), command)
})

test('a shard index out of range is refused', () => {
  assert.throws(() => shard(commands, 0, 4), /shard 0\/4/)
  assert.throws(() => shard(commands, 5, 4), /shard 5\/4/)
})

test('a command that stays quiet fails and is killed with its children, and its processes are listed', async () => {
  const errors = []
  const write = process.stderr.write
  process.stderr.write = (chunk) => (errors.push(String(chunk)), true)
  try {
    const sleeper = `node -e "console.log('started'); setTimeout(() => {}, 60_000)"`
    // the shell starts the node child, which ends by itself only after a minute, in case this
    // test is killed: unless the whole group is killed, the pipes stay open and runCommand
    // waits for it
    assert.equal(await runCommand(`${sleeper} && echo never`, { quietMs: 500 }), false)
  } finally {
    process.stderr.write = write
  }
  const text = errors.join('')
  assert.match(text, /no output for 1 s; its processes:/)
  if (process.platform !== 'win32') assert.match(text, /setTimeout/)
})

test('a quiet command stuck in a busy loop prints the JavaScript stack it is in', async (t) => {
  if (process.platform === 'win32') return t.skip('no process groups or SIGUSR1')
  const errors = []
  const write = process.stderr.write
  process.stderr.write = (chunk) => (errors.push(String(chunk)), true)
  try {
    const busy = `node -e "function spinsForever() { const end = Date.now() + 60_000; while (Date.now() < end) {} } console.log('started'); spinsForever()"`
    assert.equal(await runCommand(busy, { quietMs: 500 }), false)
  } finally {
    process.stderr.write = write
  }
  assert.match(errors.join(''), /the JavaScript stack of \d+:\n {2}spinsForever /)
})

test('a failed vitest file is run once more on GitHub, and only a test file that failed', async () => {
  // the real path, as vitest names the file (macOS's temp folder is a link to /private/var)
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'test-shard-'))
  try {
    writeFileSync(join(dir, 'vitest.config.mjs'), 'export default {}\n')
    const vitest = fileURLToPath(
      new URL('../../../node_modules/vitest/dist/index.js', import.meta.url),
    )
    // fails on its first run, passes on its second
    writeFileSync(
      join(dir, 'once.test.mjs'),
      `import { existsSync, writeFileSync } from 'node:fs'
import { expect, test } from ${JSON.stringify(vitest)}
test('passes the second time', () => {
  const mark = ${JSON.stringify(join(dir, 'ran'))}
  const again = existsSync(mark)
  writeFileSync(mark, '')
  expect(again).toBe(true)
})
`,
    )
    writeFileSync(
      join(dir, 'never.test.mjs'),
      `import { expect, test } from ${JSON.stringify(vitest)}\ntest('fails', () => expect(1).toBe(2))\n`,
    )
    const annotated = []
    const command = `node ${fileURLToPath(new URL('../../../node_modules/vitest/vitest.mjs', import.meta.url))} run --reporter=github-actions once.test.mjs`
    assert.equal(await runCommand(command, { cwd: dir, annotated }), false)
    assert.deepEqual(annotated, [join(dir, 'once.test.mjs')])
    assert.equal(await rerunFailedFiles(annotated, {}), undefined, 'not off GitHub')
    assert.deepEqual(await rerunFailedFiles(annotated, { GITHUB_ACTIONS: 'true' }), annotated)
    const never = [join(dir, 'never.test.mjs')]
    assert.equal(await rerunFailedFiles(never, { GITHUB_ACTIONS: 'true' }), undefined)
    const unhandled = [join(dir, 'once.test.mjs'), '(unhandled)']
    assert.equal(await rerunFailedFiles(unhandled, { GITHUB_ACTIONS: 'true' }), undefined)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a command that ends is passed or failed by its exit code', async () => {
  assert.equal(await runCommand('node -e "process.exit(0)"'), true)
  assert.equal(await runCommand('node -e "process.exit(3)"'), false)
})

test('ci.yml runs each shard of its matrix once', () => {
  const total = Number(
    ci.match(/node tools\/ci\/test-shard\.mjs \$\{\{ matrix\.shard \}\}\/(\d+)/)?.[1],
  )
  assert.ok(total > 1)
  const list = [...Array(total).keys()].map((n) => n + 1).join(', ')
  assert.ok(ci.includes(`|| '[${list}]') }}`))
})
