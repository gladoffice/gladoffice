// SPDX-License-Identifier: Apache-2.0
// Wall-clock assertions in tests (docs/testing/e2e.md, Timing in tests).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { boxesInPolls, check, refused } from '../check-timing-asserts.mjs'
import { expectBudget, median, perfSkipReason } from '../testing/perf-gate.mjs'

test('an elapsed time compared with a fixed upper limit is refused', () => {
  assert.deepEqual(
    refused('const t0 = performance.now()\nrun()\nexpect(performance.now() - t0).toBeLessThan(50)'),
    [3],
  )
  assert.deepEqual(
    refused(
      'const started = Date.now()\nconst ms = Date.now() - started\nexpect(ms).toBeLessThan(9)',
    ),
    [3],
  )
  // a clock read later, a time pushed, one picked out of them, a node:test assert
  assert.deepEqual(
    refused('let t = performance.now()\nconst first = at - t\nexpect(first).toBeLessThan(500)'),
    [3],
  )
  assert.deepEqual(
    refused(
      'steps.push(performance.now() - s)\nconst mid = steps[2]\nexpect(mid).toBeLessThanOrEqual(8)',
    ),
    [3],
  )
  assert.deepEqual(refused('const t0 = Date.now()\nassert.ok(Date.now() - t0 < 2000)'), [2])
  // two clock reads subtracted later
  assert.deepEqual(
    refused(
      'const start = performance.now()\nconst end = performance.now()\nexpect(end - start).toBeLessThan(500)',
    ),
    [3],
  )
  // a time a page measured and handed back, by its name
  assert.deepEqual(refused('const x = performance.now() - a\nexpect(openMs).toBeLessThan(5)'), [2])
})

test('an assertion over several lines, or of a comparison, is refused too', () => {
  const ms = 'const t0 = performance.now()\nrun()\nconst ms = performance.now() - t0\n'
  for (const assertion of [
    'expect(\n  ms,\n  `took ${ms} ms (limit 500)`,\n).toBeLessThan(500)',
    'expect(ms).toBeLessThan(\n  500,\n)',
    'expect(ms, "too slow").toBeLessThan(500)',
    'expect(ms < 500).toBe(true)',
    'assert.ok(\n  ms < 500,\n  "too slow",\n)',
  ])
    assert.deepEqual(refused(ms + assertion), [4], assertion)
  assert.deepEqual(
    refused(`${ms}// Hang guard: minutes before\nexpect(\n  ms,\n  'x',\n).toBeLessThan(9000)`),
    [],
  )
  // the time in the message only
  assert.deepEqual(refused(`${ms}expect(count, \`\${ms} ms\`).toBeLessThan(500)`), [])
  assert.deepEqual(refused(`${ms}expect(ms < 500).toBe(false)`), [])
})

test('a hang guard, a ratio, a lower limit, a budget or a media time is fine', () => {
  const now = 'const t0 = performance.now()\n'
  assert.deepEqual(
    refused(
      `${now}// Hang guard: minutes before\nexpect(performance.now() - t0).toBeLessThan(5000)`,
    ),
    [],
  )
  assert.deepEqual(
    refused(`${now}const took = performance.now() - t0\nexpect(again).toBeLessThan(took / 5)`),
    [],
  )
  assert.deepEqual(
    refused(`${now}const took = performance.now() - t0\nexpect(took).toBeGreaterThan(110)`),
    [],
  )
  assert.deepEqual(
    refused(
      `${now}const a = performance.now() - t0\nconst b = performance.now() - t0\nassert.ok(b < a * 2)\nassert.ok(1 < a)`,
    ),
    [],
  )
  assert.deepEqual(
    refused(`${now}expectBudget(expect, 'open, ms', performance.now() - t0, 300)`),
    [],
  )
  assert.deepEqual(
    refused(`${now}expect(durationMs).toBeLessThan(9)\nexpect(a[0] - t0[1]).toBeLessThan(2)`),
    [],
  )
})

test('a box taken as given inside expect.poll is refused', () => {
  assert.deepEqual(
    boxesInPolls('await expect.poll(async () => (await bar.boundingBox())!.y).toBe(0)'),
    [1],
  )
  // on a line of its own, in a poll that a comment and options surround
  assert.deepEqual(
    boxesInPolls(
      "await expect\n  // ')'\n  .poll(\n    async () => {\n      const box = (await a.locator('b').boundingBox())!\n      return box.x\n    },\n    { timeout: 9 },\n  )\n  .toBe(0)",
    ),
    [5],
  )
  const fine = [
    'const box = (await bar.boundingBox())!',
    'await expect.poll(async () => (await bar.boundingBox())?.y).toBe(0)',
    'await expect.poll(async () => names.get(id)!).toBe(0)',
    // toPass runs its body again when it throws
    'await expect(async () => {\n  expect((await bar.boundingBox())!.y).toBe(0)\n}).toPass()',
  ]
  for (const text of fine) assert.deepEqual(boxesInPolls(text), [], text)
  // read with no clock in the file
  assert.deepEqual(
    check(
      ['e2e/web/f.spec.ts'],
      () => 'expect.poll(async () => (await bar.boundingBox())!.y).toBe(0)',
    ),
    ['e2e/web/f.spec.ts:1'],
  )
})

test('only test files outside the upstream engines are read', () => {
  const text = 'const t = Date.now()\nexpect(Date.now() - t).toBeLessThan(5)'
  const files = [
    'apps/docs/tests/a.test.ts',
    'apps/docs/src/b.test.ts',
    'e2e/web/c.spec.ts',
    'apps/docs/src/d.ts',
    'packages/docx-engine/tests/e.test.ts',
  ]
  assert.deepEqual(
    check(files, () => text),
    ['apps/docs/tests/a.test.ts:2', 'apps/docs/src/b.test.ts:2', 'e2e/web/c.spec.ts:2'],
  )
  // a file that reads a clock is read for a time the page handed back, too
  const handed =
    'const openMs = await page.evaluate(() => performance.now())\nexpect(openMs).toBeLessThan(500)'
  assert.deepEqual(
    check(['e2e/web/d.spec.ts'], () => handed),
    ['e2e/web/d.spec.ts:2'],
  )
  assert.deepEqual(
    check(['e2e/web/e.spec.ts'], () => 'expect(ms).toBeLessThan(5)'),
    [],
  )
})

test('a budget is checked in CI or on an idle machine, and only printed otherwise', () => {
  assert.equal(perfSkipReason({ CI: 'true' }, 40, 20), '')
  assert.equal(perfSkipReason({}, 4, 20), '')
  assert.match(perfSkipReason({}, 19, 20), /load is 19\.0, over 5/)
  assert.equal(perfSkipReason({ GLADOFFICE_PERF_MAX_LOAD: '25' }, 19, 20), '')
  assert.equal(perfSkipReason({ GLADOFFICE_PERF: '1' }, 40, 20), '')
  assert.match(
    perfSkipReason({ CI: 'true', GLADOFFICE_E2E_CPU_THROTTLE: '4' }, 1, 20),
    /slowed 4 times/,
  )
  assert.equal(perfSkipReason({ CI: 'true', GLADOFFICE_E2E_CPU_THROTTLE: '1' }, 1, 20), '')
  const checked = []
  const expect = (value, label) => ({
    toBeLessThan: (limit) => checked.push([label, value, limit]),
  })
  expectBudget(expect, 'open, ms', 618, 400, 'the 1-minute load is 19.0')
  assert.deepEqual(checked, [])
  expectBudget(expect, 'open, ms', 618, 400, '')
  assert.deepEqual(checked, [['open, ms', 618, 400]])
  assert.equal(median([5, 1, 3]), 3)
})
