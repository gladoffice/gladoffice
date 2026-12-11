// SPDX-License-Identifier: Apache-2.0
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
  const addon: UpdatesAddon = {
    updatesDue: () => true,
    updatesFound: (latest) =>
      (status = latest ? { state: 'available', version: latest, action } : { state: 'current' }),
    updatesStatus: (next) => void (status = next),
    updatesVerify: vi.fn(async (_file: string, signature: string) => {
      expect(readFileSync(signature, 'utf8')).toBe('signed')
      if (!valid.shift()) throw new Error('not signed by our key')
    }),
  }
  const seen: boolean[] = []
  const updater = {
    checkForUpdates: vi.fn(async () => {
      seen.push(updates.requesting)
      return { isUpdateAvailable: true, updateInfo: { version: '1.1.0' } }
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
  return { updates, updater, options, seen, settled, status: () => status }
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
