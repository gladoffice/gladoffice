// SPDX-License-Identifier: Apache-2.0
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  truncateSync,
  writeFileSync,
} from 'node:fs'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { stagedPath } from './appimage'
import {
  Updates,
  packageKind,
  releaseWithFeed,
  signatureUrl,
  type Status,
  type UpdatesAddon,
} from './updates'

// a rename the system refuses, which no folder of this account's own shows, and a disk nearly full
const failing = vi.hoisted(() => ({
  rename: undefined as (() => void) | undefined,
  free: undefined as number | undefined,
}))
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>()
  return {
    ...fs,
    renameSync: (from: string, to: string) => (failing.rename ?? fs.renameSync)(from, to),
    statfsSync: (path: string) =>
      failing.free === undefined ? fs.statfsSync(path) : { bavail: failing.free, bsize: 1 },
  }
})

const folders: string[] = []
afterEach(() => {
  failing.free = undefined
  vi.unstubAllEnvs()
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

const newFolder = () => {
  const folder = mkdtempSync(join(tmpdir(), 'gladoffice-updates-'))
  folders.push(folder)
  return folder
}

function setup(action: Status['action'], valid: boolean[], appImage?: string) {
  const file = join(newFolder(), 'GladOffice-linux-x86_64.AppImage')
  let status: Status = { state: 'idle' }
  const feed = { version: '1.1.0', systemManaged: false }
  const addon: UpdatesAddon = {
    updatesDue: () => true,
    updatesSystemManaged: () => feed.systemManaged,
    updatesFound: (latest) =>
      (status = latest ? { state: 'available', version: latest, action } : { state: 'current' }),
    updatesStatus: (next) => void (status = next),
    updatesVerify: vi.fn(async (_file: string, signature: string, version: string) => {
      expect(version).toBe(feed.version)
      if (!existsSync(signature)) throw new Error('no signature')
      expect(readFileSync(signature, 'utf8')).toBe('signed')
      if (!valid.shift()) throw new Error('not signed by our key')
    }),
  }
  const seen: boolean[] = []
  const updater = {
    checkForUpdates: vi.fn(async () => {
      seen.push(updates.requesting)
      return { isUpdateAvailable: true, updateInfo: { version: feed.version } }
    }),
    downloadUpdate: vi.fn(async () => {
      seen.push(updates.requesting)
      writeFileSync(file, 'package')
      return [file]
    }),
    install: vi.fn(() => true),
  }
  const options = {
    addon,
    updater: () => updater,
    send: vi.fn(),
    fetchSignature: vi.fn(async () => new TextEncoder().encode('signed')),
    quit: vi.fn(),
    feed: 'http://127.0.0.1:4190/feed',
    key: null,
    cache: dirname(file),
    appImage,
  }
  const updates = new Updates(options)
  const settled = () => vi.waitFor(() => expect(status.state).not.toBe('downloading'))
  return { updates, updater, options, seen, settled, feed, file, status: () => status }
}

describe('updates in the main process', () => {
  it('Update now installs only after a valid signature, then quits and starts the new version', async () => {
    const { updates, updater, options, seen, settled, status } = setup('offer', [false, true])
    const found = await updates.check(true)
    expect(found).toEqual({ state: 'available', version: '1.1.0', action: 'offer' })
    expect(options.send).toHaveBeenCalledWith(found)
    expect(updates.install(found).state).toBe('downloading')
    await settled()
    expect(status().state).toBe('failed')
    expect(options.fetchSignature).toHaveBeenCalledWith(
      'http://127.0.0.1:4190/feed/GladOffice-linux-x86_64.AppImage.minisig',
    )
    expect(options.quit).not.toHaveBeenCalled()
    updates.quitting()
    expect(updater.install).not.toHaveBeenCalled()

    updates.install(found)
    await settled()
    expect(status()).toEqual({ state: 'ready', version: '1.1.0' })
    expect(options.quit).toHaveBeenCalledOnce()
    updates.quitting()
    expect(updater.install).toHaveBeenCalledWith(false, true)
    expect(seen).toEqual([true, true, true])
    expect(updates.requesting).toBe(false)
  })

  it('the Auto setting downloads at once and installs when the app quits, without a restart', async () => {
    const { updates, updater, options, settled, status } = setup('install', [true])
    expect((await updates.check(true)).state).toBe('downloading')
    await settled()
    expect(status()).toEqual({ state: 'ready', version: '1.1.0' })
    expect(options.send).toHaveBeenLastCalledWith({ state: 'ready', version: '1.1.0' })
    expect(options.quit).not.toHaveBeenCalled()
    // found again: not downloaded again
    expect(await updates.check(true)).toEqual({ state: 'ready', version: '1.1.0' })
    expect(updater.downloadUpdate).toHaveBeenCalledOnce()
    updates.quitting()
    expect(updater.install).toHaveBeenCalledWith(false, false)
  })

  it('the Windows installer shows its window, and opens the app only after Update now', async () => {
    // electron-updater's own class: what it starts the downloaded installer with
    const { NsisUpdater } = createRequire(import.meta.url)('electron-updater/out/NsisUpdater.js')
    for (const now of [true, false]) {
      const { updates, updater, settled } = setup(now ? 'offer' : 'install', [true])
      const started = vi.fn(async () => true)
      const nsis = Object.assign(Object.create(NsisUpdater.prototype), {
        downloadedUpdateHelper: { file: 'C:\\setup.exe', downloadedFileInfo: {} },
        _logger: { info() {} },
        spawnLog: started,
      })
      updater.install.mockImplementation((...args: unknown[]) => nsis.install(...args))
      const found = await updates.check(true)
      if (now) updates.install(found)
      await settled()
      updates.quitting()
      // no /S: a silent installer lets Windows shut down while no version is installed
      expect(started).toHaveBeenCalledWith(
        'C:\\setup.exe',
        now ? ['--updated', '--force-run'] : ['--updated'],
      )
    }
  })

  it('an app an installer closes starts no installer of its own; kept open, it does when the user closes it', async () => {
    const { updates, updater, settled } = setup('install', [true])
    await updates.check(true)
    await settled()
    updates.giveWay(true)
    updates.quitting()
    expect(updater.install).not.toHaveBeenCalled()
    // Cancel in the app's question, and later the user's own close
    updates.giveWay(false)
    updates.quitting()
    expect(updater.install).toHaveBeenCalledWith(false, false)
  })

  it('Clear all data forgets an update waiting to install and deletes its cache', async () => {
    const { updates, updater, settled, status, file } = setup('install', [true])
    await updates.check(true)
    await settled()
    updates.forget()
    expect(existsSync(file)).toBe(false)
    expect(status()).toEqual({ state: 'idle' })
    updates.quitting()
    expect(updater.install).not.toHaveBeenCalled()
  })

  it("a check the user asked for answers in the dialog; a failed one counts as the day's", async () => {
    const { updates, updater, options } = setup('download', [])
    expect(await updates.check(false)).toMatchObject({ state: 'available', action: 'download' })
    expect(options.send).not.toHaveBeenCalled()
    updater.checkForUpdates.mockRejectedValueOnce(new Error('offline'))
    expect(await updates.check(false)).toEqual({ state: 'failed' })
    expect(updater.downloadUpdate).not.toHaveBeenCalled()
  })
})

// a new version that is a script, which leaves a mark when it runs
const NEW = '#!/bin/sh\nprintf %s "$APPIMAGE_EXTRACT_AND_RUN" > "$0.ran"\n'

describe.skipIf(process.platform === 'win32')('replacing the AppImage', () => {
  function installed(action: Status['action']) {
    const appImage = join(newFolder(), 'My GladOffice.AppImage')
    writeFileSync(appImage, '#!/bin/sh\ntouch "$0.old-ran"\n', { mode: 0o700 })
    const run = setup(action, [true, true], appImage)
    run.updater.downloadUpdate.mockImplementation(async () => {
      writeFileSync(run.file, NEW)
      return [run.file]
    })
    return { ...run, appImage, staged: stagedPath(appImage), old: readFileSync(appImage, 'utf8') }
  }

  it('the installed AppImage stays whole until the verified new one, beside it, takes its place at quit', async () => {
    const { updates, updater, options, settled, status, file, appImage, staged, old } =
      installed('install')
    await updates.check(true)
    await settled()
    expect(status().state).toBe('ready')
    expect(readFileSync(appImage, 'utf8')).toBe(old)
    // what is checked is the file that is installed, not the download it was copied from
    expect(options.addon.updatesVerify).toHaveBeenCalledWith(
      staged,
      `${file}.minisig`,
      '1.1.0',
      null,
    )
    expect(options.fetchSignature).toHaveBeenCalledWith(
      'http://127.0.0.1:4190/feed/GladOffice-linux-x86_64.AppImage.minisig',
    )
    const { ino } = statSync(staged)
    updates.quitting()
    // a rename: the same file, never half written under the installed name
    expect(statSync(appImage)).toMatchObject({ ino })
    expect(statSync(appImage).mode & 0o777).toBe(0o700)
    expect(readFileSync(appImage, 'utf8')).toBe(NEW)
    expect(existsSync(staged)).toBe(false)
    // electron-updater's own install deletes the installed file first
    expect(updater.install).not.toHaveBeenCalled()
  })

  it('Update now starts the new AppImage, or the old one when it could not be replaced', async () => {
    for (const replaced of [true, false]) {
      const { updates, options, settled, status, appImage, staged, old } = installed('offer')
      updates.install(await updates.check(true))
      await settled()
      expect(options.quit).toHaveBeenCalledOnce()
      if (!replaced) rmSync(staged)
      expect(status().state).toBe('ready')
      updates.quitting()
      expect(readFileSync(appImage, 'utf8')).toBe(replaced ? NEW : old)
      await vi.waitFor(
        () => expect(existsSync(`${appImage}.${replaced ? 'ran' : 'old-ran'}`)).toBe(true),
        10_000,
      )
    }
  })

  it('an AppImage deleted, moved or replaced while the app runs is left as it is', async () => {
    const newer = 'a newer version, put there by hand'
    const changes: ((appImage: string) => void)[] = [
      (appImage) => rmSync(appImage),
      (appImage) => renameSync(appImage, `${appImage}.moved`),
      (appImage) => {
        writeFileSync(`${appImage}.new`, newer)
        renameSync(`${appImage}.new`, appImage)
      },
    ]
    for (const [index, change] of changes.entries()) {
      const { updates, options, settled, status, appImage, staged } = installed('install')
      await updates.check(true)
      await settled()
      expect(status().state).toBe('ready')
      change(appImage)
      // Update now would quit and have nothing of its own to start
      const offered = { state: 'available', version: '1.1.0', action: 'download' }
      expect(updates.install(status())).toEqual(offered)
      expect(options.send).toHaveBeenLastCalledWith(offered)
      expect(options.quit).not.toHaveBeenCalled()
      updates.quitting()
      expect(existsSync(appImage) && readFileSync(appImage, 'utf8')).toBe(index === 2 && newer)
      expect(existsSync(staged)).toBe(false)
    }
  })

  it('two accounts that share one AppImage keep their updates apart', () => {
    const uid = vi.spyOn(process, 'getuid')
    const names = [1000, 1001].map((id) => {
      uid.mockReturnValue(id)
      return stagedPath('/srv/G.AppImage')
    })
    uid.mockRestore()
    expect(names).toEqual(['/srv/.G.AppImage.1000.update', '/srv/.G.AppImage.1001.update'])
  })

  it('an AppImage that runs unpacked, for want of FUSE, starts its new version unpacked too', async () => {
    for (const [appDir, value] of [
      ['/tmp/appimage_extracted_0a1b', '1'],
      ['/tmp/.mount_GladOfAbCd', ''],
    ] as const) {
      vi.stubEnv('APPDIR', appDir)
      const { updates, settled, appImage } = installed('offer')
      updates.install(await updates.check(true))
      await settled()
      updates.quitting()
      await vi.waitFor(() => expect(existsSync(`${appImage}.ran`)).toBe(true), 10_000)
      await vi.waitFor(() => expect(readFileSync(`${appImage}.ran`, 'utf8')).toBe(value))
    }
  })

  it('an AppImage in a folder it cannot write offers the download page, before anything is downloaded', async () => {
    for (const action of ['install', 'offer'] as const) {
      const { updates, updater, options, appImage } = installed(action)
      chmodSync(join(appImage, '..'), 0o555)
      const offered = { state: 'available', version: '1.1.0', action: 'download' }
      expect(await updates.check(true)).toEqual(offered)
      expect(options.send).toHaveBeenLastCalledWith(offered)
      expect(updater.downloadUpdate).not.toHaveBeenCalled()
      chmodSync(join(appImage, '..'), 0o755)
    }
  })

  it('a new AppImage that cannot be put beside the installed one offers the download page and quits nothing', async () => {
    const { updates, updater, options, settled, status, appImage, staged, old } = installed('offer')
    const found = await updates.check(true)
    // as a full disk: the copy fails
    mkdirSync(staged)
    writeFileSync(join(staged, 'x'), '')
    updates.install(found)
    await settled()
    const offered = { state: 'available', version: '1.1.0', action: 'download' }
    expect(status()).toEqual(offered)
    expect(options.send).toHaveBeenLastCalledWith(offered)
    expect(options.quit).not.toHaveBeenCalled()
    updates.quitting()
    expect(readFileSync(appImage, 'utf8')).toBe(old)
    // the next day's check does not download it again
    rmSync(staged, { recursive: true })
    expect(await updates.check(true)).toEqual(offered)
    expect(updater.downloadUpdate).toHaveBeenCalledOnce()
  })

  it('without room for the new AppImage, or in a sticky folder where another account owns the file, nothing is downloaded', async () => {
    const offered = { state: 'available', version: '1.1.0', action: 'download' }
    const full = installed('install')
    // the new version takes about as much room as the installed one: a sparse file of 8 TB
    truncateSync(full.appImage, 8e12)
    expect(await full.updates.check(true)).toEqual(offered)
    expect(full.updater.downloadUpdate).not.toHaveBeenCalled()

    const sticky = installed('install')
    chmodSync(dirname(sticky.appImage), 0o1777)
    const uid = vi.spyOn(process, 'getuid').mockReturnValue(process.getuid!() + 1)
    expect(await sticky.updates.check(true)).toEqual(offered)
    expect(sticky.updater.downloadUpdate).not.toHaveBeenCalled()
    uid.mockRestore()
    expect((await sticky.updates.check(true)).state).toBe('downloading')
    await sticky.settled()
  })

  it('a version that could not be installed is only offered by hand, after a restart too, and a newer one installs again', async () => {
    const { updates, updater, options, settled, status, feed, appImage, staged } =
      installed('install')
    await updates.check(true)
    await settled()
    expect(status().state).toBe('ready')
    // the rename at quit fails, though the folder looked fine
    const { rename } = failing
    failing.rename = () => {
      throw new Error('EPERM')
    }
    updates.quitting()
    failing.rename = rename
    expect(existsSync(staged)).toBe(true)

    const again = new Updates(options)
    const offered = { state: 'available', version: '1.1.0', action: 'download' }
    expect(await again.check(true)).toEqual(offered)
    expect(again.install({ ...offered, action: 'offer' } as Status)).toEqual(offered)
    expect(updater.downloadUpdate).toHaveBeenCalledOnce()
    feed.version = '1.2.0'
    expect((await again.check(true)).state).toBe('downloading')
    await settled()
    expect(status().state).toBe('ready')
    again.quitting()
    expect(readFileSync(appImage, 'utf8')).toBe(NEW)
  })

  it('a refused AppImage leaves the cache too, and never takes the installed one’s place', async () => {
    const { updates, updater, options, settled, status, file, appImage, old } = installed('install')
    options.addon.updatesVerify = async (checked, signature) => {
      // as updates.rs does with a file it refuses
      rmSync(checked)
      rmSync(signature)
      throw new Error('not signed by our key')
    }
    await updates.check(true)
    await settled()
    expect(status()).toEqual({ state: 'failed' })
    expect(updater.downloadUpdate).toHaveBeenCalledOnce()
    expect(existsSync(file)).toBe(false)
    updates.quitting()
    expect(readFileSync(appImage, 'utf8')).toBe(old)
    expect(updater.install).not.toHaveBeenCalled()
  })

  it('an update that waited when the computer was shut down is not downloaded again, and its download goes once installed', async () => {
    const { updates, updater, options, settled, status, appImage, staged, old } =
      installed('install')
    // electron-updater's own class says whether a download of an earlier run still counts
    const { DownloadedUpdateHelper } = createRequire(import.meta.url)(
      'electron-updater/out/DownloadedUpdateHelper.js',
    )
    const info = { sha512: createHash('sha512').update(NEW).digest('base64') }
    const pending = join(options.cache, 'pending', 'new.AppImage')
    let requests = 0
    updater.downloadUpdate.mockImplementation(async () => {
      const helper = new DownloadedUpdateHelper(options.cache)
      const file = { info }
      const found = await helper.validateDownloadedPath(pending, {}, file, { info() {}, warn() {} })
      if (found) return [found]
      requests += 1
      mkdirSync(dirname(pending), { recursive: true })
      writeFileSync(pending, NEW)
      await helper.setDownloadedFile(pending, null, {}, file, 'new.AppImage', true)
      return [pending]
    })
    await updates.check(true)
    await settled()
    expect(status().state).toBe('ready')

    // no `quitting`: the next run finds the app as it was
    const again = new Updates(options)
    vi.useFakeTimers()
    again.start()
    vi.useRealTimers()
    expect(existsSync(staged)).toBe(false)
    // the disk needs room for the copy only
    failing.free = old.length
    await again.check(true)
    await settled()
    expect(status().state).toBe('ready')
    expect(requests).toBe(1)
    again.quitting()
    expect(readFileSync(appImage, 'utf8')).toBe(NEW)
    expect(existsSync(pending)).toBe(false)
  })

  it('a download left in the cache goes once a check finds nothing newer than the app', async () => {
    const { updates, updater, options, status } = installed('install')
    const [left, kept] = ['pending/new.AppImage', 'installer.exe'].map((name) =>
      join(options.cache, name),
    ) as [string, string]
    mkdirSync(dirname(left), { recursive: true })
    writeFileSync(left, NEW)
    // what electron-updater downloads the next version's difference from
    writeFileSync(kept, 'installer')
    updater.checkForUpdates.mockResolvedValue({
      isUpdateAvailable: false,
      updateInfo: { version: '1.1.0' },
    })
    await updates.check(true)
    expect(status().state).toBe('current')
    expect([existsSync(left), existsSync(kept)]).toEqual([false, true])
  })

  it('a verified package cleaned away meanwhile is downloaded again, and one a crash left is deleted at start', async () => {
    const { updates, updater, options, settled, status, staged } = installed('install')
    writeFileSync(staged, 'half')
    vi.useFakeTimers()
    updates.start()
    vi.useRealTimers()
    expect(existsSync(staged)).toBe(false)
    await updates.check(true)
    await settled()
    rmSync(staged)
    expect(updates.install(status()).state).toBe('downloading')
    await settled()
    expect(updater.downloadUpdate).toHaveBeenCalledTimes(2)
    expect(options.quit).toHaveBeenCalledOnce()
    expect(existsSync(staged)).toBe(true)
  })
})

describe('what the review found (2026-12-11)', () => {
  it('a newer download takes back the install a verified one had: nothing unverified installs at quit', async () => {
    const { updates, updater, feed, settled, status } = setup('install', [true, true])
    await updates.check(true)
    await settled()
    feed.version = '1.2.0'
    let release = () => {}
    updater.downloadUpdate.mockImplementationOnce(
      () => new Promise((done) => (release = () => done(['/c/GladOffice-linux-x86_64.AppImage']))),
    )
    expect((await updates.check(true)).state).toBe('downloading')
    updates.quitting()
    expect(updater.install).not.toHaveBeenCalled()
    release()
    await vi.waitFor(() => expect(status()).toEqual({ state: 'failed' }))
  })

  it('a check during a download starts no second one', async () => {
    const { updates, updater, settled } = setup('install', [true])
    let release = () => {}
    updater.downloadUpdate.mockImplementationOnce(
      () => new Promise((done) => (release = () => done(['/c/GladOffice-linux-x86_64.AppImage']))),
    )
    expect((await updates.check(true)).state).toBe('downloading')
    expect((await updates.check(false)).state).toBe('downloading')
    expect(updater.downloadUpdate).toHaveBeenCalledOnce()
    release()
    await settled()
  })

  it('the Store package and an apt-managed .deb never ask GitHub, not even on Check for updates', async () => {
    const { updates, updater, feed } = setup('system-updater', [])
    feed.systemManaged = true
    expect(await updates.check(false)).toEqual({ state: 'idle' })
    expect(updater.checkForUpdates).not.toHaveBeenCalled()
  })

  it('a signature left from an earlier run is never used when the new one cannot be fetched', async () => {
    const { updates, options, file, settled, status } = setup('install', [true])
    writeFileSync(`${file}.minisig`, 'signed')
    options.fetchSignature.mockRejectedValueOnce(new Error('404'))
    await updates.check(true)
    await settled()
    expect(status()).toEqual({ state: 'failed' })
  })
})

it("a package's signature is beside it: on the test feed or its version's GitHub release", () => {
  expect(signatureUrl('/c/pending/GladOffice-windows-x64-setup.exe', '1.1.0')).toBe(
    'https://github.com/gladoffice/gladoffice/releases/download/v1.1.0/GladOffice-windows-x64-setup.exe.minisig',
  )
  expect(signatureUrl('/c/x.AppImage', '1.1.0', 'http://127.0.0.1:4190/')).toBe(
    'http://127.0.0.1:4190/x.AppImage.minisig',
  )
})

describe('which release (the owner order of 2026-12-14: web first, then Linux, then Windows)', () => {
  const RELEASES = 'https://github.com/gladoffice/gladoffice/releases'
  const entry = (tag: string) =>
    `<entry><id>tag:github.com,2008:Repository/1/${tag}</id><link type="text/html" rel="alternate" href="${RELEASES}/tag/${tag}"/><title>GladOffice ${tag}</title></entry>`
  // newest first, as GitHub writes it: a web-only release, one with no packages, a
  // Windows-only one and the Linux one
  const atom = `<?xml version="1.0"?><feed>${[
    'v1.0.0-alpha.4',
    'assets-20261113',
    'v1.0.0-alpha.3',
    'v1.0.0-alpha.2',
  ]
    .map(entry)
    .join('')}</feed>`
  const assets = new Set([
    `${RELEASES}/download/v1.0.0-alpha.3/latest.yml`,
    `${RELEASES}/download/v1.0.0-alpha.2/latest-linux.yml`,
    `${RELEASES}/download/v1.0.0-alpha.2/latest.yml`,
  ])
  function github(status: (url: string) => number | undefined = () => undefined) {
    const asked: string[] = []
    const fetch = vi.fn(async (url: string, init?: { method?: string }) => {
      asked.push(`${init?.method ?? 'GET'} ${url}`)
      const code = status(url) ?? (url === `${RELEASES}.atom` ? 200 : assets.has(url) ? 200 : 404)
      return { ok: code < 300, status: code, text: async () => atom }
    })
    return { fetch, asked }
  }

  it("the check takes the newest release that carries this system's feed, passing over web-only releases", async () => {
    const linux = github()
    expect(await releaseWithFeed('linux', '1.0.0-alpha.1', linux.fetch)).toEqual({
      url: `${RELEASES}/download/v1.0.0-alpha.2/`,
      version: '1.0.0-alpha.2',
    })
    expect(linux.asked).toEqual([
      `GET ${RELEASES}.atom`,
      `HEAD ${RELEASES}/download/v1.0.0-alpha.4/latest-linux.yml`,
      `HEAD ${RELEASES}/download/v1.0.0-alpha.3/latest-linux.yml`,
      `HEAD ${RELEASES}/download/v1.0.0-alpha.2/latest-linux.yml`,
    ])
    const windows = github()
    expect((await releaseWithFeed('win32', '1.0.0-alpha.1', windows.fetch))?.url).toBe(
      `${RELEASES}/download/v1.0.0-alpha.3/`,
    )
    // the converter's release is no version: never asked
    expect(windows.asked.some((line) => line.includes('assets-'))).toBe(false)
  })

  it("no release with this system's feed is no update, and a failed request fails the check", async () => {
    const mac = github()
    // macOS, unsigned, has no feed: its .dmg marks a release that is for it
    for (const arch of ['arm64', 'x64']) {
      expect(await releaseWithFeed('darwin', '1.0.0-alpha.1', mac.fetch, arch)).toBeNull()
      expect(mac.asked.at(-1)).toBe(
        `HEAD ${RELEASES}/download/v1.0.0-alpha.2/GladOffice-macos-${arch}.dmg`,
      )
    }
    const failing = (code: number, where: string) =>
      github((url) => (url.includes(where) ? code : undefined)).fetch
    await expect(releaseWithFeed('linux', '1.0.0-alpha.1', failing(500, '.atom'))).rejects.toThrow(
      /500/,
    )
    await expect(
      releaseWithFeed('linux', '1.0.0-alpha.1', failing(503, 'alpha.3')),
    ).rejects.toThrow(/503/)
  })

  it('a copy takes only releases of its own channel or a steadier one, as the GitHub provider did', async () => {
    // a stable copy never asks a pre-release: none of these is for it
    const stable = github()
    expect(await releaseWithFeed('linux', '1.0.0', stable.fetch)).toBeNull()
    expect(stable.asked).toEqual([`GET ${RELEASES}.atom`])
    // a beta copy passes over the alpha releases
    const beta = github()
    expect(await releaseWithFeed('linux', '1.0.0-beta.1', beta.fetch)).toBeNull()
    expect(beta.asked).toEqual([`GET ${RELEASES}.atom`])
  })
})

it('the package kind: an AppImage by its variable, NSIS when packaged on Windows, a .dmg on macOS, else other', () => {
  expect(packageKind('linux', false, { APPIMAGE: '/a/G.AppImage' }, '/nowhere')).toBe('appimage')
  expect(packageKind('win32', true, {}, '/nowhere')).toBe('nsis')
  expect(packageKind('win32', false, {}, '/nowhere')).toBe('other')
  expect(packageKind('linux', true, {}, '/nowhere')).toBe('other')
  expect(packageKind('darwin', true, {}, '/nowhere')).toBe('dmg')
  expect(packageKind('darwin', false, {}, '/nowhere')).toBe('other')
  const resources = mkdtempSync(join(tmpdir(), 'gladoffice-resources-'))
  folders.push(resources)
  writeFileSync(join(resources, 'package-type'), 'deb\n')
  expect(packageKind('linux', true, {}, resources)).toBe('deb')
  writeFileSync(join(resources, 'package-type'), 'rpm')
  expect(packageKind('linux', true, {}, resources)).toBe('rpm')
  writeFileSync(join(resources, 'package-type'), 'flatpak\n')
  expect(packageKind('linux', true, {}, resources)).toBe('flatpak')
})

// links and paths as Linux has them
it.skipIf(process.platform === 'win32')('an AppImage is the one the app runs from', () => {
  const resources = mkdtempSync(join(tmpdir(), 'gladoffice-resources-'))
  folders.push(resources)
  writeFileSync(join(resources, 'package-type'), 'deb\n')
  // it runs from where its runtime put it, under whatever name a link gives that
  const mount = join(resources, 'mount')
  mkdirSync(mount)
  const own = { APPIMAGE: '/a/G.AppImage', APPDIR: mount }
  const inside = join(realpathSync(mount), 'gladoffice')
  expect(packageKind('linux', true, own, '/nowhere', inside)).toBe('appimage')
  // GladOffice opened by another program's AppImage inherits its variables
  expect(packageKind('linux', true, own, resources, '/opt/GladOffice/gladoffice')).toBe('deb')
  expect(packageKind('linux', true, own, '/nowhere', '/home/a/unpacked/gladoffice')).toBe('other')
  expect(packageKind('linux', true, { APPIMAGE: '/a/G.AppImage' }, '/nowhere')).toBe('other')
})
