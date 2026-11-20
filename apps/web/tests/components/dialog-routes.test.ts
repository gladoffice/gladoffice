// SPDX-License-Identifier: Apache-2.0
// The address of the shell's AI settings dialog (docs/spec/shell.md, Header): #/ai-settings
// opens it over Home; any other address, #/about of the former About dialog included, is
// not its own.
import { beforeEach, expect, it } from 'vitest'
import { followDialogRoute, ui } from '../../src/lib/ui.svelte'

beforeEach(() => {
  ui.aiOpen = false
})

it('#/ai-settings opens AI settings', () => {
  expect(followDialogRoute('ai-settings')).toBe(true)
  expect(ui.aiOpen).toBe(true)
})

it('another address is not a dialog route and opens nothing', () => {
  for (const route of ['home', 'convert', 'about', 'about-us', ''])
    expect(followDialogRoute(route)).toBe(false)
  expect(ui.aiOpen).toBe(false)
})
