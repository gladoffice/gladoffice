// SPDX-License-Identifier: Apache-2.0
// The Alpha install scripts (docs/spec/agent-connector.md#alpha-scope): install.sh is run with
// a fake node and npx on the PATH; install.ps1 is checked as text (no PowerShell here).
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { tempDir } from './helpers'

const DIR = resolve(__dirname, '..', 'connector')
const VERSION = JSON.parse(readFileSync(resolve(__dirname, '..', 'package.json'), 'utf8')).version
const SH = join(DIR, 'install.sh')
const PS1 = join(DIR, 'install.ps1')

/** Runs install.sh as `curl | bash` does (the script on stdin) with fake node and npx. */
function runSh(node: string | null, args: string[] = []) {
  const bin = join(tempDir(), 'bin')
  mkdirSync(bin)
  const log = join(bin, 'npx.log')
  if (node !== null) {
    writeFileSync(join(bin, 'node'), `#!/bin/sh\necho ${node}\n`)
    chmodSync(join(bin, 'node'), 0o755)
    writeFileSync(join(bin, 'npx'), `#!/bin/sh\necho "$@" > ${JSON.stringify(log)}\n`)
    chmodSync(join(bin, 'npx'), 0o755)
  }
  const r = spawnSync('bash', ['-s', '--', ...args], {
    input: readFileSync(SH),
    encoding: 'utf8',
    env: { PATH: `${bin}:/usr/bin:/bin`, HOME: bin },
  })
  return { ...r, npx: existsSync(log) ? readFileSync(log, 'utf8').trim() : null }
}

describe.runIf(process.platform !== 'win32')('install.sh', () => {
  it('install.sh runs npx setup with the package version when Node is new enough', () => {
    const r = runSh('22.12.0')
    expect(r.status, r.stderr).toBe(0)
    expect(r.npx).toBe(`-y gladoffice@${VERSION} setup`)
    expect(runSh('24.1.0', ['--remove']).npx).toBe(`-y gladoffice@${VERSION} setup --remove`)
  })

  it('install.sh stops with how to install Node when Node is missing or too old', () => {
    for (const node of [null, '22.11.0', '20.18.1']) {
      const r = runSh(node)
      expect(r.status, `${node}`).toBe(1)
      expect(r.stderr).toContain('Node.js 22.12 or newer')
      expect(r.stderr).toContain('https://nodejs.org')
      expect(r.npx).toBeNull()
    }
  })
})

describe('install.ps1', () => {
  it('install.ps1 checks Node 22.12 and runs npx setup with the package version', () => {
    const text = readFileSync(PS1, 'utf8')
    expect(text).toContain(`$GladOfficeVersion = '${VERSION}'`)
    expect(text).toContain('$NodeMinMajor = 22')
    expect(text).toContain('$NodeMinMinor = 12')
    expect(text).toContain('& npx -y "gladoffice@$GladOfficeVersion" setup @SetupArgs')
    // run through `iex`: exit would close the user's window
    expect(text).not.toMatch(/^\s*exit\b/m)
  })

  it('both scripts carry the package version', () => {
    expect(readFileSync(SH, 'utf8')).toContain(`GLADOFFICE_VERSION="${VERSION}"`)
  })
})
