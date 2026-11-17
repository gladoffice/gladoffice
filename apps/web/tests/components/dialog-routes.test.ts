// SPDX-License-Identifier: Apache-2.0
// The addresses of the shell's dialogs (docs/spec/shell.md, Header): #/ai-settings and
// #/about open AI settings and About over Home (the static pages' links use them); any
// other address is not theirs.
import { beforeEach, expect, it } from 'vitest'
import { followDialogRoute, ui } from '../../src/lib/ui.svelte'

beforeEach(() => {
  ui.aiOpen = false
  ui.aboutOpen = false
})

it('#/ai-settings opens AI settings and #/about opens About, one at a time', () => {
  expect(followDialogRoute('ai-settings')).toBe(true)
  expect([ui.aiOpen, ui.aboutOpen]).toEqual([true, false])
  expect(followDialogRoute('about')).toBe(true)
  expect([ui.aiOpen, ui.aboutOpen]).toEqual([false, true])
})

it('another address is not a dialog route and opens nothing', () => {
  for (const route of ['home', 'convert', 'about-us', ''])
    expect(followDialogRoute(route)).toBe(false)
  expect([ui.aiOpen, ui.aboutOpen]).toEqual([false, false])
})
