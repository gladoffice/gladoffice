// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Install dialog's address (docs/spec/shell.md, Install › Address).
import { beforeEach, expect, it, vi } from 'vitest'
import {
  followInstallRoute,
  install,
  installClosed,
  openInstall,
} from '../../src/lib/install.svelte'

beforeEach(() => {
  history.replaceState(null, '', '#/doc-1')
  install.open = false
  vi.restoreAllMocks()
})

it('opening Install adds #/install, and closing it returns to the address it was opened over', () => {
  const back = vi.spyOn(history, 'back').mockImplementation(() => {})
  openInstall()
  expect(install.open).toBe(true)
  expect(location.hash).toBe('#/install')
  installClosed()
  expect(install.open).toBe(false)
  expect(back).toHaveBeenCalledTimes(1)
})

it('the #/install address opens Install over Home, and closing it leaves Home', () => {
  const back = vi.spyOn(history, 'back').mockImplementation(() => {})
  history.replaceState(null, '', '#/install')
  expect(followInstallRoute(location.hash)).toBe(true)
  expect(install.open).toBe(true)
  installClosed()
  expect(back).not.toHaveBeenCalled()
  expect(location.hash).toBe('#/home')
  // Back or Forward to another address closes it
  openInstall()
  expect(followInstallRoute('#/doc-1')).toBe(false)
  expect(install.open).toBe(false)
})
