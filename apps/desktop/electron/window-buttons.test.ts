// SPDX-License-Identifier: Apache-2.0
// docs/spec/desktop.md, Window frame; the real buttons are in e2e/desktop/probe.spec.ts.
import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import { expect, it, vi } from 'vitest'
import { followBarColor, windowFrame } from './window-buttons'

const light = { inForcedColorsMode: false, shouldUseDarkColors: false }
const dark = { inForcedColorsMode: false, shouldUseDarkColors: true }
const contrast = { inForcedColorsMode: true, shouldUseDarkColors: true }

it('only Windows draws its own window buttons over the bar', () => {
  expect(windowFrame('linux', light)).toEqual({ frame: false })
  expect(windowFrame('darwin', light)).toEqual({ titleBarStyle: 'hidden' })
  expect(windowFrame('win32', light)).toEqual({
    titleBarStyle: 'hidden',
    titleBarOverlay: { height: 44, color: '#00000000', symbolColor: '#000000' },
  })
  expect(windowFrame('win32', dark).titleBarOverlay).toMatchObject({ symbolColor: '#ffffff' })
  // a contrast theme's own colours
  expect(windowFrame('win32', contrast).titleBarOverlay).toEqual({ height: 44 })
})

it("the Windows buttons follow the bar's colour, but not in a contrast theme", () => {
  const follow = (platform: NodeJS.Platform, theme = light) => {
    const webContents = new EventEmitter()
    const setTitleBarOverlay = vi.fn()
    followBarColor({ webContents, setTitleBarOverlay } as unknown as BrowserWindow, platform, theme)
    return (color: string | null) => {
      setTitleBarOverlay.mockClear()
      webContents.emit('did-change-theme-color', {}, color)
      return setTitleBarOverlay.mock.calls[0]?.[0].symbolColor
    }
  }
  const windows = follow('win32')
  // the bar of both themes, on Home and with a file's tab active (packages/ui/src/tokens.css)
  expect(['#ffffff', '#f6f7f8'].map(windows)).toEqual(['#000000', '#000000'])
  expect(['#252525', '#202020'].map(windows)).toEqual(['#ffffff', '#ffffff'])
  expect(windows(null)).toBeUndefined()
  expect(follow('win32', contrast)('#252525')).toBeUndefined()
  expect(follow('linux')('#252525')).toBeUndefined()
})
