// SPDX-License-Identifier: Apache-2.0
// Vitest global setup of the engine packages: one temp folder for the run, removed after it.
// Upstream's tests leave theirs behind, and cleaning up in each of them would be an edit that
// every update meets again (UPSTREAM.md).
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Node reads TMPDIR on Linux and macOS, TEMP on Windows
const NAMES = ['TMPDIR', 'TEMP', 'TMP']

export default function setup() {
  const before = NAMES.map((name) => process.env[name])
  const dir = mkdtempSync(join(tmpdir(), 'engine-tests-'))
  for (const name of NAMES) process.env[name] = dir
  return () => {
    NAMES.forEach((name, i) => {
      if (before[i] === undefined) delete process.env[name]
      else process.env[name] = before[i]
    })
    rmSync(dir, { recursive: true, force: true })
  }
}
