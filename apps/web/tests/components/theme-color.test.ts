// SPDX-License-Identifier: Apache-2.0
// The installed app's window buttons sit on the bar's colour (docs/spec/shell.md, Header,
// The bar is the title bar; Tabs › Look).
import { expect, it } from 'vitest'
import { syncThemeColor } from '../../src/lib/title-bar.svelte'

it("the window controls overlay takes the bar's shade while a file's tab is active", () => {
  const meta = document.head.appendChild(document.createElement('meta'))
  meta.name = 'theme-color'
  meta.content = '#brand'
  document.documentElement.style.setProperty('--chrome-bg', '#plain')
  document.documentElement.style.setProperty('--tab-strip-bg', '#shade')
  syncThemeColor(true)
  expect(meta.content).toBe('#plain')
  syncThemeColor(true, true)
  expect(meta.content).toBe('#shade')
  syncThemeColor(false, true)
  expect(meta.content).toBe('#brand')
})
