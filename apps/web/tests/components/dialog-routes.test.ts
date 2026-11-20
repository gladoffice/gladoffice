// SPDX-License-Identifier: Apache-2.0
// The addresses of the shell's AI settings and Settings dialogs (docs/spec/shell.md, Header,
// Settings): #/ai-settings and #/settings open them over Home, one at a time; any other
// address, #/about of the former About dialog included, is not theirs.
import { beforeEach, expect, it } from 'vitest'
import { followDialogRoute, ui } from '../../src/lib/ui.svelte'

beforeEach(() => {
  ui.aiOpen = false
  ui.settingsOpen = false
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
