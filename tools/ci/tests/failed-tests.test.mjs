// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import test from 'node:test'
import { failedTests } from '../failed-tests.mjs'

test('a run names each failed test with its line and first error, and the flaky ones apart', () => {
  const spec = (title, status, results) => ({
    title,
    file: 'home.spec.ts',
    line: 7,
    tests: [{ projectName: 'webkit', status, results }],
  })
  const failure = {
    status: 'failed',
    error: { message: '\u001b[31mError: no menu\u001b[39m\nCall log', location: { line: 12 } },
  }
  const report = {
    suites: [
      {
        title: 'home.spec.ts',
        specs: [
          spec('opens', 'expected', [{ status: 'passed' }]),
          spec('left out', 'skipped', [{ status: 'skipped' }]),
          spec('hangs', 'unexpected', [{ status: 'timedOut' }]),
        ],
        suites: [
          {
            title: 'menu',
            specs: [
              spec('shows', 'unexpected', [failure, failure]),
              spec('hides', 'flaky', [failure, { status: 'passed' }]),
            ],
          },
        ],
      },
    ],
  }
  assert.equal(
    failedTests(report, 'macos').trim(),
    [
      '### macos: 2 failed, 1 passed on retry',
      '',
      '- home.spec.ts:7 › menu › shows (webkit, line 12): Error: no menu',
      '- home.spec.ts:7 › hangs (webkit): timedOut',
      '',
      'Passed on retry:',
      '',
      '- home.spec.ts:7 › menu › hides (webkit, line 12): Error: no menu',
    ].join('\n'),
  )
  assert.match(failedTests({ suites: [] }, 'linux'), /### linux: 0 failed, 0 passed on retry/)
})
