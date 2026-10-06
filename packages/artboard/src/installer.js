// Downloads the Artboard desktop app from GitHub Releases, checks it and installs it.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream, readFileSync } from 'node:fs'
import { chmod, copyFile, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, delimiter, dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { parseArgs } from 'node:util'

/** @typedef {{ name: string, size: number, browser_download_url: string }} Asset */
/** @typedef {{ tag_name: string, assets: Asset[] }} Release */
/** @typedef {'darwin' | 'win32' | 'linux'} Platform */
/** @typedef {{ platform: Platform, arch: string, os: string, ext: string }} Target */

export const REPO = 'artboard/artboard'
export const APP_NAME = 'Artboard'
export const CHECKSUMS_FILE = 'SHA256SUMS'
export const VERSION = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
).version

const USER_AGENT = `artboard-installer/${VERSION}`

/**
 * Release asset naming scheme, also used by .github/workflows/release.yml:
 * `Artboard_<version>_<os>_<arch>.<ext>`, e.g. `Artboard_0.1.0_linux_x64.AppImage`.
 * `ext` is the file the installer uses; the workflow also publishes `.dmg` for manual downloads.
 */
export const TARGETS = {
  darwin: { os: 'macos', ext: 'app.tar.gz' },
  win32: { os: 'windows', ext: 'setup.exe' },
  linux: { os: 'linux', ext: 'AppImage' },
}
export const ARCHS = ['x64', 'arm64']

/**
 * @param {string} version
 * @param {Platform} platform
 * @param {string} arch
 * @param {string} [ext]
 */
export function assetName(version, platform, arch, ext = TARGETS[platform].ext) {
  return `${APP_NAME}_${version}_${TARGETS[platform].os}_${arch}.${ext}`
}

/**
 * @param {string} platform a `process.platform` value
 * @param {string} arch a `process.arch` value
 * @returns {Target}
 */
export function detectTarget(platform, arch) {
  if (!Object.hasOwn(TARGETS, platform) || !ARCHS.includes(arch)) {
    throw new Error(
      `There is no Artboard desktop build for ${platform}/${arch}. ` +
        'Supported: macOS, Windows and Linux on x64 or arm64.',
    )
  }
  const p = /** @type {Platform} */ (platform)
  return { platform: p, arch, ...TARGETS[p] }
}

/**
 * @param {string} url
 * @param {string | undefined} token
 * @returns {Promise<Release | null>}
 */
async function getRelease(url, token) {
  /** @type {Record<string, string>} */
  const headers = {
    accept: 'application/vnd.github+json',
    'user-agent': USER_AGENT,
    'x-github-api-version': '2022-11-28',
  }
  if (token) headers.authorization = `Bearer ${token}`
  const res = await fetch(url, { headers })
  if (res.ok) return /** @type {Release} */ (await res.json())
  if (res.status === 404) return null
  if (res.status === 403 || res.status === 429) {
    throw new Error(
      `GitHub refused the request (${res.status}), most likely the hourly limit for anonymous ` +
        'API calls. Set GITHUB_TOKEN to a GitHub token, or try again later.',
    )
  }
  throw new Error(`GitHub API request failed: ${res.status} ${res.statusText} (${url})`)
}

/**
 * The release tagged `v<version>`, or the newest release with `latest`.
 * @param {{ version: string, latest?: boolean, token?: string }} options
 * @returns {Promise<Release>}
 */
export async function findRelease({ version, latest, token }) {
  const base = `https://api.github.com/repos/${REPO}/releases`
  const release = await getRelease(latest ? `${base}/latest` : `${base}/tags/v${version}`, token)
  if (release) return release
  throw new Error(
    latest
      ? `No published release found at https://github.com/${REPO}/releases.`
      : `No release v${version} at https://github.com/${REPO}/releases. ` +
          'Run with --latest to install the newest release instead.',
  )
}

/**
 * @param {Release} release
 * @param {Target} target
 */
export function pickAssets(release, target) {
  const version = release.tag_name.replace(/^v/, '')
  const name = assetName(version, target.platform, target.arch)
  const asset = release.assets.find((a) => a.name === name)
  const checksums = release.assets.find((a) => a.name === CHECKSUMS_FILE)
  if (!asset) throw new Error(`Release ${release.tag_name} has no ${name}.`)
  if (!checksums) {
    throw new Error(
      `Release ${release.tag_name} has no ${CHECKSUMS_FILE}, so ${name} can't be verified.`,
    )
  }
  return { version, asset, checksums }
}

/**
 * Reads the hash for `name` from a `sha256sum`-style file (`<hex>  <name>` per line).
 * @param {string} text
 * @param {string} name
 */
export function expectedSha256(text, name) {
  for (const line of text.split('\n')) {
    const match = /^([0-9a-fA-F]{64}) [ *](.+)$/.exec(line.trim())
    if (match && match[2] === name) return match[1].toLowerCase()
  }
  throw new Error(`${CHECKSUMS_FILE} has no entry for ${name}.`)
}

/** @param {string} url */
async function fetchText(url) {
  const res = await fetch(url, { headers: { 'user-agent': USER_AGENT } })
  if (!res.ok) throw new Error(`Download failed: ${res.status} ${res.statusText} (${url})`)
  return res.text()
}

/**
 * Streams `url` into `file` and returns the file's SHA-256 (hex).
 * @param {string} url
 * @param {string} file
 * @param {(received: number, total: number) => void} [onProgress]
 */
export async function download(url, file, onProgress = () => {}) {
  const res = await fetch(url, { headers: { 'user-agent': USER_AGENT } })
  if (!res.ok || !res.body)
    throw new Error(`Download failed: ${res.status} ${res.statusText} (${url})`)
  const total = Number(res.headers.get('content-length')) || 0
  const hash = createHash('sha256')
  let received = 0
  await pipeline(
    res.body,
    /** @param {AsyncIterable<Uint8Array>} chunks */
    async function* (chunks) {
      for await (const chunk of chunks) {
        hash.update(chunk)
        received += chunk.length
        onProgress(received, total)
        yield chunk
      }
    },
    createWriteStream(file),
  )
  return hash.digest('hex')
}

/**
 * Where the app ends up (on Windows: the per-user NSIS installer's default folder).
 * @param {Target} target
 * @param {{ home: string, env: NodeJS.ProcessEnv, system?: boolean }} options
 */
export function destination(target, { home, env, system }) {
  if (target.platform === 'darwin') {
    return join(system ? '/Applications' : join(home, 'Applications'), `${APP_NAME}.app`)
  }
  if (target.platform === 'win32') {
    return join(env.LOCALAPPDATA || join(home, 'AppData', 'Local'), APP_NAME)
  }
  return join(home, '.local', 'bin', 'artboard-app')
}

/**
 * @param {string} command
 * @param {string[]} args
 * @returns {Promise<void>}
 */
function run(command, args) {
  return new Promise((resolve, reject) => {
    execFile(command, args, (error, _stdout, stderr) => {
      if (error)
        reject(new Error(`${basename(command)} failed: ${String(stderr).trim() || error.message}`))
      else resolve()
    })
  })
}

/** @typedef {{ file: string, dest: string, work: string, home: string, env: NodeJS.ProcessEnv }} InstallContext */

/** @param {InstallContext} ctx */
async function installMac({ file, dest, work }) {
  const unpacked = join(work, 'unpacked')
  await mkdir(unpacked)
  await run('tar', ['-xzf', file, '-C', unpacked])
  await mkdir(dirname(dest), { recursive: true })
  await rm(dest, { recursive: true, force: true })
  // ditto keeps the bundle's symlinks, permissions and code signature intact.
  await run('ditto', [join(unpacked, `${APP_NAME}.app`), dest])
  return [
    `Installed ${dest}`,
    `Launch:    open "${dest}" (or find Artboard in Launchpad / Spotlight)`,
    `Uninstall: rm -rf "${dest}"`,
  ]
}

/** @param {InstallContext} ctx */
async function installWindows({ file, dest }) {
  // Tauri's NSIS installer installs per user (no admin rights); /S runs it silently.
  await run(file, ['/S'])
  return [
    `Installed Artboard for the current user (by default in ${dest})`,
    'Launch:    Start menu > Artboard',
    'Uninstall: Settings > Apps > Installed apps > Artboard > Uninstall',
  ]
}

/** @param {string} exec */
function desktopEntry(exec) {
  return [
    '[Desktop Entry]',
    'Type=Application',
    `Name=${APP_NAME}`,
    'Comment=Free open-source design editor',
    `Exec="${exec}" %U`,
    'Terminal=false',
    'Categories=Graphics;',
    '',
  ].join('\n')
}

/** @param {InstallContext} ctx */
async function installLinux({ file, dest, home, env }) {
  await mkdir(dirname(dest), { recursive: true })
  // Copy next to the target, then rename: replacing a running AppImage in place fails (ETXTBSY).
  await copyFile(file, `${dest}.new`)
  await chmod(`${dest}.new`, 0o755)
  await rename(`${dest}.new`, dest)
  const entry = join(
    env.XDG_DATA_HOME || join(home, '.local', 'share'),
    'applications',
    'artboard.desktop',
  )
  await mkdir(dirname(entry), { recursive: true })
  await writeFile(entry, desktopEntry(dest))
  const onPath = (env.PATH ?? '').split(delimiter).includes(dirname(dest))
  return [
    `Installed ${dest}`,
    `Added the menu entry ${entry}`,
    `Launch:    Artboard in your app menu, or ${onPath ? basename(dest) : dest}`,
    `Uninstall: rm "${dest}" "${entry}"`,
    'AppImages need FUSE 2 (package libfuse2 or libfuse2t64) if the app does not start.',
  ]
}

const INSTALLERS = { darwin: installMac, win32: installWindows, linux: installLinux }

export const USAGE = `Usage: npx artboard [options]

Installs the Artboard desktop app for this computer and your user account:
downloads release v${VERSION} from https://github.com/${REPO}/releases,
checks its SHA-256 and installs it.

Options:
  --latest       install the newest release instead of v${VERSION}
  --system       macOS only: install into /Applications instead of ~/Applications
  --dry-run      show the chosen file, URL and destination; download nothing
  -h, --help     show this help
  -v, --version  print the installer version

Set GITHUB_TOKEN to use your own GitHub API rate limit.`

/** @param {number} bytes */
const mb = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`

/** @param {number} received @param {number} total */
function showProgress(received, total) {
  if (!process.stderr.isTTY) return
  const text = total ? `${Math.floor((received * 100) / total)}% of ${mb(total)}` : mb(received)
  process.stderr.write(`\r  downloading... ${text}   `)
}

/**
 * @param {string[]} argv
 * @param {{ platform?: string, arch?: string, home?: string, env?: NodeJS.ProcessEnv, log?: (line: string) => void }} [deps]
 */
export async function main(argv, deps = {}) {
  const {
    platform = process.platform,
    arch = process.arch,
    home = homedir(),
    env = process.env,
    log = console.log,
  } = deps
  const { values: opts } = parseArgs({
    args: argv,
    options: {
      latest: { type: 'boolean' },
      system: { type: 'boolean' },
      'dry-run': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  })
  if (opts.help) return log(USAGE)
  if (opts.version) return log(VERSION)

  const target = detectTarget(platform, arch)
  if (opts.system && target.platform !== 'darwin')
    throw new Error('--system only applies to macOS.')
  const release = await findRelease({
    version: VERSION,
    latest: opts.latest,
    token: env.GITHUB_TOKEN,
  })
  const { version, asset, checksums } = pickAssets(release, target)
  const dest = destination(target, { home, env, system: opts.system })
  log(`Artboard ${version} for ${target.os} ${target.arch}`)
  log(`  file:        ${asset.name} (${mb(asset.size)})`)
  log(`  from:        ${asset.browser_download_url}`)
  log(`  install to:  ${dest}`)
  if (opts['dry-run']) return log('Dry run: nothing was downloaded or installed.')

  const work = await mkdtemp(join(tmpdir(), 'artboard-'))
  try {
    const expected = expectedSha256(await fetchText(checksums.browser_download_url), asset.name)
    const file = join(work, asset.name)
    const actual = await download(asset.browser_download_url, file, showProgress)
    if (process.stderr.isTTY) process.stderr.write('\n')
    if (actual !== expected) {
      throw new Error(
        `Checksum mismatch for ${asset.name} (expected ${expected}, got ${actual}). Nothing was installed.`,
      )
    }
    log('SHA-256 checksum verified.')
    const lines = await INSTALLERS[target.platform]({ file, dest, work, home, env })
    for (const line of lines) log(line)
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}
