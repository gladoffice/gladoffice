// SPDX-License-Identifier: Apache-2.0
// What the desktop app's update checks show (docs/spec/desktop.md, Updates).
import { describe, expect, it } from 'vitest'
import { updateLine, updateNotice } from '../src/lib/desktop-updates'

describe('desktop updates', () => {
  it('an update found is announced with what this package does about it', () => {
    expect(updateNotice({ state: 'available', version: '0.2.0', action: 'offer' })).toEqual({
      key: 'appUpdatesAvailable',
      version: '0.2.0',
      button: { key: 'appUpdatesInstall', command: 'updates_install' },
    })
    expect(updateNotice({ state: 'available', version: '0.2.0', action: 'download' })).toEqual({
      key: 'appUpdatesAvailable',
      version: '0.2.0',
      button: { key: 'appUpdatesDownload', command: 'updates_open_download' },
    })
    expect(
      updateNotice({ state: 'available', version: '0.2.0', action: 'system-updater' }),
    ).toEqual({ key: 'appUpdatesSystemUpdater', version: '0.2.0' })
    expect(updateNotice({ state: 'ready', version: '0.2.0' })).toEqual({
      key: 'appUpdatesReady',
      version: '0.2.0',
    })
  })

  it('an AppImage that cannot replace its own file says so beside Download', () => {
    const status = { state: 'available', version: '0.2.0', action: 'download' } as const
    expect(updateNotice(status, 'appimage')).toEqual({
      key: 'appUpdatesCannotReplace',
      version: '0.2.0',
      button: { key: 'appUpdatesDownload', command: 'updates_open_download' },
    })
    expect(updateNotice(status, 'deb')?.key).toBe('appUpdatesAvailable')
  })

  it('a check that finds nothing or fails shows no notice, only a line in the dialog', () => {
    for (const state of ['current', 'failed', 'checking', 'idle'] as const)
      expect(updateNotice({ state })).toBeUndefined()
    expect(updateLine({ state: 'current' })?.key).toBe('appUpdatesCurrent')
    expect(updateLine({ state: 'failed' })?.key).toBe('appUpdatesFailed')
  })
})
