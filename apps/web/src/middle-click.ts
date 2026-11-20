// SPDX-License-Identifier: Apache-2.0
// The middle-click choice (docs/spec/shell.md, Settings › Links): stored by the Settings dialog
// and read on each click, by the shell and by every editor frame, so a change applies at once.
import { appKind } from '@gladoffice/platform/app-kind'
import { inAppClicks } from '@gladoffice/ui/in-app-clicks'

export const MIDDLE_CLICK_KEY = 'gladoffice-middle-click'

/** True while middle, Ctrl and ⌘ clicks are the browser's; never in the desktop app. */
export function middleClickInBrowser(): boolean {
  if (appKind() === 'desktop') return false
  try {
    return localStorage.getItem(MIDDLE_CLICK_KEY) === 'browser'
  } catch {
    return false
  }
}

/** The app's rule for middle, Ctrl and ⌘ clicks in this document (shell.md, Links to routes). */
export const followMiddleClicks = (root: Document = document): (() => void) =>
  inAppClicks(root, middleClickInBrowser)
