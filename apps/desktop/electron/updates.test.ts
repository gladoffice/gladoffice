// SPDX-License-Identifier: Apache-2.0
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Updates, packageKind, signatureUrl, type Status, type UpdatesAddon } from './updates'

const folders: string[] = []
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

function setup(action: Status['action'], valid: boolean[]) {
  const folder = mkdtempSync(join(tmpdir(), 'gladoffice-updates-'))
  folders.push(folder)
  const file = join(folder, 'GladOffice-linux-x86_64.AppImage')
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
  }
  const updates = new Updates(options)
  const settled = () => vi.waitFor(() => expect(['ready', 'failed']).toContain(status.state))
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
    expect(updater.install).toHaveBeenCalledWith(true, true)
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
    expect(updater.install).toHaveBeenCalledWith(true, false)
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

it('the package kind: an AppImage by its variable, NSIS when packaged on Windows, else other', () => {
  expect(packageKind('linux', true, { APPIMAGE: '/a/G.AppImage' }, '/nowhere')).toBe('appimage')
  expect(packageKind('linux', false, { APPIMAGE: '/a/G.AppImage' }, '/nowhere')).toBe('appimage')
  expect(packageKind('win32', true, {}, '/nowhere')).toBe('nsis')
  expect(packageKind('win32', false, {}, '/nowhere')).toBe('other')
  expect(packageKind('linux', true, {}, '/nowhere')).toBe('other')
  expect(packageKind('darwin', true, {}, '/nowhere')).toBe('other')
  const resources = mkdtempSync(join(tmpdir(), 'gladoffice-resources-'))
  folders.push(resources)
  writeFileSync(join(resources, 'package-type'), 'deb\n')
  expect(packageKind('linux', true, {}, resources)).toBe('deb')
})
