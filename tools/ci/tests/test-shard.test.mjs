// SPDX-License-Identifier: Apache-2.0
// The push tier's unit-test shards (tools/ci/test-shard.mjs; docs/testing/ci.md, Push tier).
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { WEIGHTS, rerunFailedFiles, runCommand, shard, testCommands } from '../test-shard.mjs'

const pkg = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'))
const commands = testCommands(pkg.scripts['test:all'])
const ci = readFileSync(new URL('../../../.github/workflows/ci.yml', import.meta.url), 'utf8')

test('the shards run every command of test:all once, and nothing else', () => {
  assert.ok(commands.length > 40)
  assert.ok(!commands.includes('node tools/zh-tw.mjs'))
  assert.ok(commands.includes('bun run test:web:unit'))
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

test('the shards are balanced by the measured weights and the same on every run', () => {
  const total = 4
  const load = (part) => part.reduce((sum, c) => sum + (WEIGHTS[c] ?? 5), 0)
  const loads = [1, 2, 3, 4].map((i) => load(shard(commands, i, total)))
  const heaviest = Math.max(...commands.map((c) => WEIGHTS[c] ?? 5))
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
  for (const command of Object.keys(WEIGHTS)) assert.ok(commands.includes(command), command)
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
    const sleeper = `node -e "console.log('started'); setInterval(() => {}, 1000)"`
    // the shell starts the node child, which never ends: unless the whole group is killed,
    // the pipes stay open and runCommand never resolves
    assert.equal(await runCommand(`${sleeper} && echo never`, { quietMs: 500 }), false)
  } finally {
    process.stderr.write = write
  }
  const text = errors.join('')
  assert.match(text, /no output for 1 s; its processes:/)
  if (process.platform !== 'win32') assert.match(text, /setInterval/)
})

test('a quiet command stuck in a busy loop prints the JavaScript stack it is in', async (t) => {
  if (process.platform === 'win32') return t.skip('no process groups or SIGUSR1')
  const errors = []
  const write = process.stderr.write
  process.stderr.write = (chunk) => (errors.push(String(chunk)), true)
  try {
    const busy = `node -e "function spinsForever() { for (;;) {} } console.log('started'); spinsForever()"`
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
  assert.match(ci, new RegExp(`shard: \\[${list}\\]`))
})
