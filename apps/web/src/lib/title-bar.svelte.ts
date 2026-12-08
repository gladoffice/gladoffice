// SPDX-License-Identifier: Apache-2.0
// The top bar as the window's title bar (docs/spec/shell.md, Header, The bar is the title bar).
import { platform } from '@gladoffice/platform'
import { followControlsOverlay, windowFrame, type ControlsOverlay } from '../title-bar'

export const titleBar = $state({
  frame: windowFrame(platform.app, navigator.userAgent),
  /** the installed app's window controls overlay is on */
  overlay: false,
})

/** Marks the root for the bar's title bar CSS and follows the window controls overlay. */
export function startTitleBar(root = document.documentElement): void {
  if (titleBar.frame) root.dataset.windowFrame = titleBar.frame
  const overlay = (navigator as Navigator & { windowControlsOverlay?: ControlsOverlay })
    .windowControlsOverlay
  followControlsOverlay(root, overlay, (visible) => (titleBar.overlay = visible))
}

let brandColor: string | undefined
/**
 * The browser draws its window buttons on the `theme-color`: the bar's own background while
 * the overlay is on (`shaded`: a file's tab is active, topbar.css), the brand colour
 * (index.html) otherwise. Call again after a theme change.
 */
export function syncThemeColor(overlay: boolean, shaded = false): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (!meta) return
  brandColor ??= meta.content
  const token = shaded ? '--tab-strip-bg' : '--chrome-bg'
  const bar = overlay
    ? getComputedStyle(document.documentElement).getPropertyValue(token).trim()
    : ''
  meta.content = bar || brandColor
}
