// SPDX-License-Identifier: Apache-2.0
// The Alpha install scripts (docs/spec/agent-connector.md#alpha-scope), each run with a fake
// node and npx on the PATH: install.sh in bash, install.ps1 in every PowerShell found (CI's
// Windows job runs it in both; a machine with none checks its text only).
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { tempDir } from './helpers'

const DIR = resolve(__dirname, '..', 'connector')
const VERSION = JSON.parse(readFileSync(resolve(__dirname, '..', 'package.json'), 'utf8')).version
const SH = join(DIR, 'install.sh')
const PS1 = join(DIR, 'install.ps1')
// one argument: the range's spaces must not split it
const RANGE = `gladoffice@0.0.0 - ${VERSION}`

/** The fake npx's arguments, one per line. */
const npxArgs = (log: string) =>
  existsSync(log) ? readFileSync(log, 'utf8').trim().split(/\r?\n/) : null

/** Runs install.sh as `curl | bash` does (the script on stdin) with fake node and npx. */
function runSh(node: string | null, args: string[] = []) {
  const bin = join(tempDir(), 'bin')
  mkdirSync(bin)
  const log = join(bin, 'npx.log')
  if (node !== null) {
    writeFileSync(join(bin, 'node'), `#!/bin/sh\necho ${node}\n`)
    chmodSync(join(bin, 'node'), 0o755)
    writeFileSync(join(bin, 'npx'), `#!/bin/sh\nprintf '%s\\n' "$@" > ${JSON.stringify(log)}\n`)
    chmodSync(join(bin, 'npx'), 0o755)
  }
  const r = spawnSync('bash', ['-s', '--', ...args], {
    input: readFileSync(SH),
    encoding: 'utf8',
    env: { PATH: `${bin}:/usr/bin:/bin`, HOME: bin },
  })
  return { ...r, npx: npxArgs(log) }
}

describe.runIf(process.platform !== 'win32')('install.sh', () => {
  it('install.sh runs npx setup for the package version or older when Node is new enough', () => {
    const r = runSh('22.12.0')
    expect(r.status, r.stderr).toBe(0)
    expect(r.npx).toEqual(['-y', RANGE, 'setup'])
    expect(runSh('24.1.0', ['--remove']).npx).toEqual(['-y', RANGE, 'setup', '--remove'])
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

/**
 * The PowerShells on this machine by their full path: Windows has both (Windows PowerShell 5.1
 * is what `irm | iex` meets by default), GitHub's Linux and macOS runners have pwsh.
 */
const POWERSHELLS = ['pwsh', 'powershell'].flatMap((name) => {
  const r = spawnSync(name, ['-NoProfile', '-Command', '(Get-Process -Id $PID).Path'], {
    encoding: 'utf8',
  })
  return r.status === 0 ? [r.stdout.trim()] : []
})

/**
 * Runs install.ps1 in `shell` as the connector page says: `irm … | iex`, or with arguments
 * `& ([scriptblock]::Create((irm …))) --remove`; with fake node and npx on the PATH.
 */
function runPs1(shell: string, node: string | null, args: string[] = []) {
  const bin = join(tempDir(), 'bin')
  mkdirSync(bin)
  const log = join(bin, 'npx.log')
  if (node !== null) {
    writeFileSync(join(bin, 'node.ps1'), `Write-Output '${node}'\n`)
    writeFileSync(join(bin, 'npx.ps1'), `$args | Set-Content -LiteralPath '${log}'\n`)
  }
  const script = `(Get-Content -Raw -LiteralPath '${PS1}')`
  const run = args.length
    ? `& ([scriptblock]::Create(${script})) ${args.join(' ')}`
    : `${script} | Invoke-Expression`
  // Windows spells it Path: a second PATH beside it would be ambiguous
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^path$/i.test(k)))
  const r = spawnSync(
    shell,
    [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-Command',
      `${run}; exit $LASTEXITCODE`,
    ],
    { encoding: 'utf8', env: { ...env, PATH: bin } },
  )
  return { ...r, npx: npxArgs(log) }
}

describe.each(POWERSHELLS)('install.ps1 in %s', (shell) => {
  it('install.ps1 runs npx setup for the package version or older when Node is new enough', () => {
    const r = runPs1(shell, '22.12.0')
    expect(r.status, r.stdout + r.stderr).toBe(0)
    expect(r.npx).toEqual(['-y', RANGE, 'setup'])
    expect(runPs1(shell, '24.1.0', ['--remove']).npx).toEqual(['-y', RANGE, 'setup', '--remove'])
  })

  it('install.ps1 stops with how to install Node when Node is missing or too old', () => {
    for (const node of [null, '22.11.0', '20.18.1']) {
      const r = runPs1(shell, node)
      expect(r.status, `${node}`).toBe(1)
      expect(r.stdout).toContain('Node.js 22.12 or newer')
      expect(r.stdout).toContain('https://nodejs.org')
      expect(r.npx).toBeNull()
    }
  })
})

describe('install.ps1', () => {
  it('install.ps1 checks Node 22.12 and runs npx setup for the package version or older', () => {
    const text = readFileSync(PS1, 'utf8')
    expect(text).toContain(`$GladOfficeVersion = '${VERSION}'`)
    expect(text).toContain('$NodeMinMajor = 22')
    expect(text).toContain('$NodeMinMinor = 12')
    expect(text).toContain('& npx -y "gladoffice@0.0.0 - $GladOfficeVersion" setup @SetupArgs')
    // run through `iex`: exit would close the user's window
    expect(text).not.toMatch(/^\s*exit\b/m)
  })

  it('both scripts carry the package version', () => {
    expect(readFileSync(SH, 'utf8')).toContain(`GLADOFFICE_VERSION="${VERSION}"`)
  })
})
