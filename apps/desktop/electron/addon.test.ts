// SPDX-License-Identifier: Apache-2.0
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { missingSteps, nativeFiles } from './addon'

afterEach(() => vi.unstubAllEnvs())

it("a development run loads this checkout's addon, never a shared cargo target's", () => {
  vi.stubEnv('CARGO_TARGET_DIR', '/shared/cargo-native')
  vi.stubEnv('GLADOFFICE_ADDON', '')
  const files = nativeFiles(false, '/res', '/wt/apps/desktop')
  expect(files.addon).toBe(join('/wt/apps/desktop/electron/out', 'gladoffice-desktop-node.node'))
  expect(files.engine.startsWith(join('/wt/apps/desktop/electron/out'))).toBe(true)
  vi.stubEnv('GLADOFFICE_ADDON', '/x/addon.node')
  expect(nativeFiles(false, '/res', '/wt/apps/desktop').addon).toBe('/x/addon.node')
  // a packaged app takes only its own files, the addon where electron-builder unpacks it
  expect(nativeFiles(true, '/res', '/wt/apps/desktop').addon).toBe(
    join('/res', 'app.asar.unpacked', 'native', 'gladoffice-desktop-node.node'),
  )
})

it('an addon from another build is refused at start', () => {
  const steps = Object.fromEntries(
    [
      'start',
      'pageLoading',
      'shutdown',
      'launchArgs',
      'launchFiles',
      'fileDropped',
      'dialogStart',
      'plainName',
      'folderDialogStart',
      'filesPicked',
      'folderPicked',
      'updatesDue',
      'updatesSystemManaged',
      'updatesFound',
      'updatesStatus',
      'updatesVerify',
      'updatesDownloadUrl',
    ].map((name) => [name, () => undefined]),
  )
  expect(missingSteps(steps)).toEqual([])
  const { fileDropped: _, ...older } = steps
  expect(missingSteps(older)).toEqual(['fileDropped'])
})
