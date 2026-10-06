import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  assetName,
  detectTarget,
  download,
  expectedSha256,
  findRelease,
  main,
  pickAssets,
  VERSION,
} from '../src/installer.js'

vi.mock('node:child_process', () => ({ execFile: vi.fn() }))

const sha256 = (/** @type {string} */ text) => createHash('sha256').update(text).digest('hex')
const API = 'https://api.github.com/repos/artboard/artboard/releases'
const DL = `https://github.com/artboard/artboard/releases/download/v${VERSION}`

/** A release with every asset the workflow publishes, plus SHA256SUMS. */
function fakeRelease(version = VERSION) {
  const names = [
    ['darwin', 'x64'],
    ['darwin', 'arm64'],
    ['win32', 'x64'],
    ['win32', 'arm64'],
    ['linux', 'x64'],
    ['linux', 'arm64'],
  ].map(([p, a]) => assetName(version, /** @type {any} */ (p), a))
  return {
    tag_name: `v${version}`,
    assets: [...names, 'SHA256SUMS'].map((name) => ({
      name,
      size: 1_000_000,
      browser_download_url: `${DL}/${name}`,
    })),
  }
}

/**
 * Mocks fetch: the GitHub API answers with `release`, downloads with `files[name]`.
 * @param {Record<string, string>} files
 */
function mockFetch(files = {}, release = fakeRelease()) {
  const fetch = vi.fn(async (/** @type {string} */ url) => {
    if (url.startsWith(API)) return Response.json(release)
    const name = url.split('/').pop() ?? ''
    if (name in files) {
      const headers = { 'content-length': String(Buffer.byteLength(files[name])) }
      return new Response(files[name], { headers })
    }
    return new Response('not found', { status: 404, statusText: 'Not Found' })
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

/** @type {string} */
let home
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'artboard-test-home-'))
  vi.mocked(execFile).mockReset()
  vi.mocked(execFile).mockImplementation(
    /** @type {any} */ (
      (/** @type {any} */ _cmd, /** @type {any} */ _args, /** @type {any} */ cb) => cb(null, '', '')
    ),
  )
})
afterEach(async () => {
  vi.unstubAllGlobals()
  await rm(home, { recursive: true, force: true })
})

/** @param {string[]} argv @param {Record<string, unknown>} [deps] */
async function runMain(argv, deps = {}) {
  /** @type {string[]} */
  const lines = []
  await main(argv, {
    platform: 'linux',
    arch: 'x64',
    home,
    env: {},
    log: (l) => lines.push(l),
    ...deps,
  })
  return lines.join('\n')
}

describe('platform and asset names', () => {
  it.each([
    ['darwin', 'arm64', 'Artboard_1.2.3_macos_arm64.app.tar.gz'],
    ['darwin', 'x64', 'Artboard_1.2.3_macos_x64.app.tar.gz'],
    ['win32', 'x64', 'Artboard_1.2.3_windows_x64.setup.exe'],
    ['win32', 'arm64', 'Artboard_1.2.3_windows_arm64.setup.exe'],
    ['linux', 'x64', 'Artboard_1.2.3_linux_x64.AppImage'],
    ['linux', 'arm64', 'Artboard_1.2.3_linux_arm64.AppImage'],
  ])('%s %s -> %s', (platform, arch, name) => {
    const target = detectTarget(platform, arch)
    expect(assetName('1.2.3', target.platform, target.arch)).toBe(name)
    expect(pickAssets(fakeRelease('1.2.3'), target).asset.name).toBe(name)
  })

  it('names the extra .dmg the same way', () => {
    expect(assetName('1.2.3', 'darwin', 'arm64', 'dmg')).toBe('Artboard_1.2.3_macos_arm64.dmg')
  })

  it.each([
    ['freebsd', 'x64'],
    ['linux', 'ia32'],
    ['toString', 'x64'],
  ])('rejects %s %s', (platform, arch) => {
    expect(() => detectTarget(platform, arch)).toThrow(/no Artboard desktop build/)
  })

  it('needs the asset and SHA256SUMS in the release', () => {
    const target = detectTarget('linux', 'x64')
    const release = fakeRelease('1.2.3')
    const noSums = { ...release, assets: release.assets.filter((a) => a.name !== 'SHA256SUMS') }
    expect(() => pickAssets(noSums, target)).toThrow(/has no SHA256SUMS/)
    expect(() => pickAssets(fakeRelease('1.2.3'), target)).not.toThrow()
    const noLinux = { ...release, assets: release.assets.filter((a) => !a.name.includes('linux')) }
    expect(() => pickAssets(noLinux, target)).toThrow(
      /has no Artboard_1.2.3_linux_x64.AppImage/,
    )
  })
})

describe('findRelease', () => {
  it('looks up the tag matching the version, anonymously by default', async () => {
    const fetch = mockFetch()
    await findRelease({ version: '1.2.3' })
    expect(fetch).toHaveBeenCalledWith(`${API}/tags/v1.2.3`, expect.anything())
    const headers = /** @type {any} */ (fetch.mock.calls[0])[1].headers
    expect(headers.authorization).toBeUndefined()
  })

  it('uses the latest release only with latest, and sends GITHUB_TOKEN', async () => {
    const fetch = mockFetch()
    await findRelease({ version: '1.2.3', latest: true, token: 'secret' })
    expect(fetch).toHaveBeenCalledWith(`${API}/latest`, expect.anything())
    expect(/** @type {any} */ (fetch.mock.calls[0])[1].headers.authorization).toBe('Bearer secret')
  })

  it('explains a missing release and the rate limit', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }))
    await expect(findRelease({ version: '9.9.9' })).rejects.toThrow(/No release v9.9.9.*--latest/)
    vi.stubGlobal('fetch', async () => new Response('', { status: 403 }))
    await expect(findRelease({ version: '9.9.9' })).rejects.toThrow(/GITHUB_TOKEN/)
  })
})

describe('checksums', () => {
  const hash = 'a'.repeat(64)

  it('reads sha256sum lines, text or binary mode, with CRLF', () => {
    const text = `${'b'.repeat(64)}  other.AppImage\r\n${hash} *app.AppImage\r\n`
    expect(expectedSha256(text, 'app.AppImage')).toBe(hash)
    expect(() => expectedSha256(text, 'missing.AppImage')).toThrow(/no entry for missing/)
  })

  it('download returns the SHA-256 of what it wrote', async () => {
    mockFetch({ 'file.bin': 'hello' })
    const file = join(home, 'file.bin')
    const progress = vi.fn()
    expect(await download(`${DL}/file.bin`, file, progress)).toBe(sha256('hello'))
    expect(await readFile(file, 'utf8')).toBe('hello')
    expect(progress).toHaveBeenLastCalledWith(5, 5)
  })
})

describe('main', () => {
  const linuxAsset = assetName(VERSION, 'linux', 'x64')

  it('--dry-run prints the choice and downloads nothing', async () => {
    const fetch = mockFetch()
    const out = await runMain(['--dry-run'])
    expect(out).toContain(`Artboard ${VERSION} for linux x64`)
    expect(out).toContain(`${DL}/${linuxAsset}`)
    expect(out).toContain(join(home, '.local', 'bin', 'artboard-app'))
    expect(out).toContain('Dry run')
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('--dry-run on macOS with --system targets /Applications', async () => {
    mockFetch()
    const out = await runMain(['--dry-run', '--system'], { platform: 'darwin', arch: 'arm64' })
    expect(out).toContain(`${assetName(VERSION, 'darwin', 'arm64')}`)
    expect(out).toContain(join('/Applications', 'Artboard.app'))
  })

  it('installs the AppImage and a menu entry on Linux', async () => {
    mockFetch({ [linuxAsset]: 'appimage', SHA256SUMS: `${sha256('appimage')}  ${linuxAsset}\n` })
    const out = await runMain([])
    const app = join(home, '.local', 'bin', 'artboard-app')
    expect(await readFile(app, 'utf8')).toBe('appimage')
    expect((await stat(app)).mode & 0o777).toBe(0o755)
    const entry = await readFile(
      join(home, '.local', 'share', 'applications', 'artboard.desktop'),
      'utf8',
    )
    expect(entry).toContain(`Exec="${app}" %U`)
    expect(out).toContain('SHA-256 checksum verified.')
    expect(out).toContain('Uninstall:')
  })

  it('refuses a download whose checksum does not match', async () => {
    mockFetch({ [linuxAsset]: 'tampered', SHA256SUMS: `${sha256('appimage')}  ${linuxAsset}\n` })
    await expect(runMain([])).rejects.toThrow(/Checksum mismatch/)
    await expect(readdir(home)).resolves.toEqual([])
  })

  it('unpacks the .app into ~/Applications on macOS', async () => {
    const name = assetName(VERSION, 'darwin', 'arm64')
    mockFetch({ [name]: 'tgz', SHA256SUMS: `${sha256('tgz')}  ${name}\n` })
    const out = await runMain([], { platform: 'darwin', arch: 'arm64' })
    const calls = vi.mocked(execFile).mock.calls.map((c) => [c[0], c[1]])
    expect(calls[0][0]).toBe('tar')
    expect(calls[0][1]).toEqual([
      '-xzf',
      expect.stringMatching(/\.app\.tar\.gz$/),
      '-C',
      expect.any(String),
    ])
    const dest = join(home, 'Applications', 'Artboard.app')
    expect(calls[1]).toEqual(['ditto', [expect.stringMatching(/Artboard\.app$/), dest]])
    expect(out).toContain(`Installed ${dest}`)
  })

  it('runs the NSIS installer silently on Windows', async () => {
    const name = assetName(VERSION, 'win32', 'x64')
    mockFetch({ [name]: 'exe', SHA256SUMS: `${sha256('exe')}  ${name}\n` })
    const out = await runMain([], {
      platform: 'win32',
      arch: 'x64',
      env: { LOCALAPPDATA: 'C:\\L' },
    })
    const [cmd, args] = vi.mocked(execFile).mock.calls[0]
    expect(cmd).toMatch(/Artboard_.*_windows_x64\.setup\.exe$/)
    expect(args).toEqual(['/S'])
    expect(out).toContain('Installed Artboard for the current user')
  })

  it('rejects --system outside macOS and unknown flags', async () => {
    mockFetch()
    await expect(runMain(['--system'])).rejects.toThrow(/only applies to macOS/)
    await expect(runMain(['--nope'])).rejects.toThrow(/Unknown option/)
  })

  it('--help and --version need no network', async () => {
    const fetch = mockFetch()
    expect(await runMain(['--help'])).toContain('Usage: npx artboard')
    expect(await runMain(['-v'])).toBe(VERSION)
    expect(fetch).not.toHaveBeenCalled()
  })
})
