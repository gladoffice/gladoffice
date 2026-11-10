// SPDX-License-Identifier: Apache-2.0
// Keeps the tests away from the GladOffice apps running on this machine: the open-file
// rule asks every endpoint in the endpoint directory (docs/spec/agent-connector.md, Open
// files), so a developer's own browser or desktop app would answer, or time out and warn.
// The directory follows XDG_RUNTIME_DIR on Linux and GLADOFFICE_HOME elsewhere.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll } from 'vitest'

const home = mkdtempSync(join(tmpdir(), 'gladoffice-test-home-'))
process.env.GLADOFFICE_HOME = home
process.env.XDG_RUNTIME_DIR = join(home, 'run')
afterAll(() => rmSync(home, { recursive: true, force: true }))
