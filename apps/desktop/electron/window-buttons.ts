// SPDX-License-Identifier: Apache-2.0
// Who draws the window's buttons (docs/spec/desktop.md, Window frame): the page on Linux, the
// system on macOS and, for Windows 11's snap layouts, on Windows.
import type { BrowserWindow, BrowserWindowConstructorOptions, NativeTheme } from 'electron'

type Theme = Pick<NativeTheme, 'inForcedColorsMode' | 'shouldUseDarkColors'>

/** the page's bar (--shell-bar-height, 45 px) without its bottom line */
const HEIGHT = 44

/** Windows draws only the symbols: the bar behind them is the page's own, in every shade. */
const symbols = (dark: boolean) => ({
  color: '#00000000',
  symbolColor: dark ? '#ffffff' : '#000000',
})

export function windowFrame(
  platform: NodeJS.Platform,
  theme: Theme,
): Pick<BrowserWindowConstructorOptions, 'frame' | 'titleBarStyle' | 'titleBarOverlay'> {
  if (platform === 'darwin') return { titleBarStyle: 'hidden' }
  if (platform !== 'win32') return { frame: false }
  return {
    titleBarStyle: 'hidden',
    // without colours Electron takes the system's, which are a contrast theme's own
    titleBarOverlay: {
      height: HEIGHT,
      ...(theme.inForcedColorsMode ? {} : symbols(theme.shouldUseDarkColors)),
    },
  }
}

/** Whether `color` (`#rrggbb`) is dark; the brand blue of a page still starting is not. */
export function isDark(color: string): boolean {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16))
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! < 100
}

/** On Windows the symbols follow the page's theme: its `theme-color` is the bar's colour. */
export function followBarColor(
  window: Pick<BrowserWindow, 'setTitleBarOverlay' | 'webContents'>,
  platform: NodeJS.Platform,
  theme: Theme,
): void {
  if (platform !== 'win32') return
  window.webContents.on('did-change-theme-color', (_event, color) => {
    if (color && !theme.inForcedColorsMode) window.setTitleBarOverlay(symbols(isDark(color)))
  })
}
