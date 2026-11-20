// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Settings dialog's choices (docs/spec/shell.md, Settings).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

beforeEach(() => {
  vi.resetModules()
  localStorage.clear()
})
afterEach(() => vi.restoreAllMocks())

it("each setting defaults to the owner's choice and stores only a change", async () => {
  const { ui } = await import('../../src/lib/ui.svelte')
  const settings = () => ({ homeHeading: ui.homeHeading, homeDescriptions: ui.homeDescriptions })
  const { setSetting } = await import('../../src/settings/store')
  const { middleClickInBrowser } = await import('../../src/middle-click')
  expect(settings()).toEqual({ homeHeading: true, homeDescriptions: true })
  expect(middleClickInBrowser()).toBe(false)
  expect(localStorage.length).toBe(0)
  setSetting('middleClickInBrowser', true)
  setSetting('homeHeading', false)
  setSetting('homeDescriptions', false)
  expect(localStorage.getItem('gladoffice-middle-click')).toBe('browser')
  expect(localStorage.getItem('gladoffice-home-heading')).toBe('hidden')
  expect(localStorage.getItem('gladoffice-home-descriptions')).toBe('hidden')
  // applied at once, and read on each click
  expect(settings()).toEqual({ homeHeading: false, homeDescriptions: false })
  expect(middleClickInBrowser()).toBe(true)
  // a new visit reads them back
  vi.resetModules()
  const again = await import('../../src/lib/ui.svelte')
  expect({
    homeHeading: again.ui.homeHeading,
    homeDescriptions: again.ui.homeDescriptions,
  }).toEqual({ homeHeading: false, homeDescriptions: false })
  // back to the defaults: nothing stored
  const store = await import('../../src/settings/store')
  store.setSetting('middleClickInBrowser', false)
  store.setSetting('homeHeading', true)
  store.setSetting('homeDescriptions', true)
  expect(localStorage.length).toBe(0)
})

it('settings survive blocked storage for the visit', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  const { ui } = await import('../../src/lib/ui.svelte')
  const settings = () => ({ homeHeading: ui.homeHeading, homeDescriptions: ui.homeDescriptions })
  const { setSetting } = await import('../../src/settings/store')
  expect(ui.homeHeading).toBe(true)
  setSetting('homeHeading', false)
  expect(ui.homeHeading).toBe(false)
  const { middleClickInBrowser } = await import('../../src/middle-click')
  expect(middleClickInBrowser()).toBe(false)
})
