// SPDX-License-Identifier: Apache-2.0
// The platform packages and the staged CLI's optional dependencies (docs/spec/native-compute.md,
// The command line, The packages), with a fake addon: scripts/native-packages.mjs.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  PLATFORMS,
  addOptionalDependencies,
  platformManifest,
  stagePlatform,
} from '../scripts/native-packages.mjs'
import { tempDir } from './helpers'

const CLI = resolve(__dirname, '..')
const SCRIPT = join(CLI, 'scripts/native-packages.mjs')
const cliPackage = () => JSON.parse(readFileSync(join(CLI, 'package.json'), 'utf8'))
const readJson = (path: string) => JSON.parse(readFileSync(path, 'utf8'))

/** a fake addon and notices for `target`, as native-notices.mjs writes them */
function inputs(target: string) {
  const dir = tempDir()
  const addon = join(dir, 'libgladoffice_cli_native.so')
  writeFileSync(addon, 'not really an addon')
  const notices = join(dir, 'notices')
  mkdirSync(notices)
  writeFileSync(join(notices, 'THIRD-PARTY-NATIVE-NOTICES.txt'), 'rav1e@0.8.1\n')
  writeFileSync(join(notices, 'native-inventory.json'), JSON.stringify({ target }))
  return { addon, notices, out: join(dir, 'package') }
}

/** the files `npm pack` would put in the tarball of `dir` */
function packed(dir: string): string[] {
  const r = spawnSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts', dir], {
    encoding: 'utf8',
    shell: process.platform === 'win32',
  })
  expect(r.status, r.stderr).toBe(0)
  // npm 10 and 11 answer an array, npm 12 an object keyed by the package name
  const [result] = Object.values(JSON.parse(r.stdout)) as { files: { path: string }[] }[]
  return result.files.map((f) => f.path).sort()
}

describe('the native platform packages', () => {
  it('are the six of platforms.json, each installed only on its system', () => {
    expect(Object.keys(PLATFORMS).sort()).toEqual([
      'darwin-arm64',
      'darwin-x64',
      'linux-arm64',
      'linux-x64',
      'win32-arm64',
      'win32-x64',
    ])
    for (const key of Object.keys(PLATFORMS)) {
      const manifest = platformManifest(key, '1.2.3')
      const [os, cpu] = key.split('-')
      expect(manifest).toMatchObject({
        name: `@gladoffice/cli-${key}`,
        version: '1.2.3',
        license: 'Apache-2.0',
        author: 'Tom Chen & GladOffice contributors',
        repository: cliPackage().repository,
        os: [os],
        cpu: [cpu],
      })
      // musl (Alpine) gets no Linux package; the other systems have no libc field
      expect(manifest.libc).toEqual(os === 'linux' ? ['glibc'] : undefined)
      // the loader requires the file by path, which an exports map would refuse
      expect(manifest).not.toHaveProperty('exports')
      expect(manifest).not.toHaveProperty('main')
    }
  })

  it('a platform package holds the addon, its licences and nothing else, at the CLI version', () => {
    const { addon, notices, out } = inputs('x86_64-unknown-linux-gnu')
    stagePlatform({ key: 'linux-x64', addon, notices, out })
    expect(readJson(join(out, 'package.json')).version).toBe(cliPackage().version)
    expect(readFileSync(join(out, 'gladoffice.node'), 'utf8')).toBe('not really an addon')
    expect(readFileSync(join(out, 'LICENSE'), 'utf8')).toContain('Apache License')
    expect(readFileSync(join(out, 'README.md'), 'utf8')).toContain('Linux x64 (glibc)')
    expect(packed(out)).toEqual([
      'LICENSE',
      'README.md',
      'gladoffice.node',
      'licenses/THIRD-PARTY-NATIVE-NOTICES.txt',
      'licenses/native-inventory.json',
      'package.json',
    ])
  })

  it('refuses notices of another target, a missing addon and an unknown platform', () => {
    const linux = inputs('x86_64-unknown-linux-gnu')
    expect(() => stagePlatform({ key: 'win32-x64', ...linux })).toThrow(
      /for x86_64-unknown-linux-gnu, not x86_64-pc-windows-msvc/,
    )
    expect(() =>
      stagePlatform({ key: 'linux-x64', ...linux, addon: join(linux.out, 'none.node') }),
    ).toThrow(/No addon/)
    expect(() => platformManifest('linux-riscv64', '1.2.3')).toThrow(/No platform/)
  })

  it('the staged gladoffice lists the six at its own exact version; the workspace lists none', () => {
    const dir = tempDir()
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ name: 'gladoffice', version: '1.0.0-alpha.0.dev.3', bin: {} }),
    )
    const r = spawnSync(process.execPath, [SCRIPT, 'cli', dir], { encoding: 'utf8' })
    expect(r.status, r.stderr).toBe(0)
    const manifest = readJson(join(dir, 'package.json'))
    expect(manifest.optionalDependencies).toEqual(
      Object.fromEntries(
        Object.keys(PLATFORMS).map((key) => [`@gladoffice/cli-${key}`, '1.0.0-alpha.0.dev.3']),
      ),
    )
    expect(manifest.bin).toEqual({})
    // the package of a version without its macOS packages names the others alone
    const others = Object.keys(PLATFORMS).filter((key) => !key.startsWith('darwin-'))
    const some = spawnSync(process.execPath, [SCRIPT, 'cli', dir, others.join(',')])
    expect(some.status).toBe(0)
    expect(readJson(join(dir, 'package.json'))).toEqual({
      ...manifest,
      optionalDependencies: Object.fromEntries(
        others.map((key) => [`@gladoffice/cli-${key}`, '1.0.0-alpha.0.dev.3']),
      ),
    })
    expect(() => addOptionalDependencies(dir, ['darwin-universal'])).toThrow(/No platform/)
    expect(cliPackage()).not.toHaveProperty('optionalDependencies')
    expect(() => addOptionalDependencies(CLI)).toThrow(/Stage a copy/)
  })
})
