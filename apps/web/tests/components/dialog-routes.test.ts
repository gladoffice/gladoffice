// SPDX-License-Identifier: Apache-2.0
// The addresses of the shell's AI settings and Settings dialogs (docs/spec/shell.md, Header,
// Settings › Address): #/ai-settings and #/settings open them over Home, one at a time; any
// other address, #/about of the former About dialog included, is not theirs. Settings keeps
// its address as the Install dialog does: opened from the gear it has a history entry of its
// own, and closing it returns to the address it was opened over.
import { beforeEach, expect, it, vi } from 'vitest'
import { followDialogRoute, openSettings, settingsClosed, ui } from '../../src/lib/ui.svelte'

beforeEach(() => {
  history.replaceState(null, '', '#/doc-1')
  ui.aiOpen = false
  ui.settingsOpen = false
  vi.restoreAllMocks()
})

it('#/ai-settings opens AI settings', () => {
  expect(followDialogRoute('ai-settings')).toBe(true)
  expect([ui.aiOpen, ui.settingsOpen]).toEqual([true, false])
})

it('#/settings opens Settings', () => {
  expect(followDialogRoute('settings')).toBe(true)
  expect([ui.aiOpen, ui.settingsOpen]).toEqual([false, true])
})

it('another address is not a dialog route and opens nothing', () => {
  for (const route of ['home', 'convert', 'about', 'about-us', 'settings-x', ''])
    expect(followDialogRoute(route)).toBe(false)
  expect([ui.aiOpen, ui.settingsOpen]).toEqual([false, false])
})

it('settings opens at #/settings and closing returns to the previous route', () => {
  const back = vi.spyOn(history, 'back').mockImplementation(() => {})
  openSettings()
  expect(ui.settingsOpen).toBe(true)
  expect(location.hash).toBe('#/settings')
  settingsClosed()
  expect(ui.settingsOpen).toBe(false)
  expect(back).toHaveBeenCalledTimes(1)
})

it('the #/settings address opens Settings over Home, and closing it leaves Home', () => {
  const back = vi.spyOn(history, 'back').mockImplementation(() => {})
  history.replaceState(null, '', '#/settings')
  expect(followDialogRoute('settings')).toBe(true)
  expect(ui.settingsOpen).toBe(true)
  settingsClosed()
  expect(back).not.toHaveBeenCalled()
  expect(location.hash).toBe('#/home')
  // Back or Forward to another address closes it
  openSettings()
  expect(followDialogRoute('doc-1')).toBe(false)
  expect(ui.settingsOpen).toBe(false)
})
