// SPDX-License-Identifier: Apache-2.0
// Each test file runs in a worker process of its own (vitest's forks pool). Its name in `ps`
// says which file (tools/ci/test-shard.mjs lists them when a run goes quiet). vitest waits
// for a worker's end of file with no timeout, and on GitHub's runner one worker never sent it
// (2026-12-19/20): a worker still alive two minutes after its file's tests names the file on
// stderr and ends, so vitest reports that file at once instead of waiting until the job's
// timeout. A worker that spins never runs this timer; the shard runner's quiet limit catches it.
import { writeSync } from 'node:fs'
import { setTimeout } from 'node:timers'
import { afterAll, expect } from 'vitest'

const file = expect.getState().testPath ?? ''
process.title = `vitest ${file}`

const LINGER_MS = 120_000

afterAll(() => {
  setTimeout(() => {
    writeSync(2, `\n${file}: its worker had not finished ${LINGER_MS / 1000} s after its tests\n`)
    process.kill(process.pid, 'SIGKILL')
  }, LINGER_MS).unref()
})
