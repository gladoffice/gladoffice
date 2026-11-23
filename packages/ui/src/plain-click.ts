// SPDX-License-Identifier: Apache-2.0
// App links (docs/spec/shell.md, Home › Links to routes): a control that goes to a route is
// an `<a href>`, so its address can be copied. The app handles a plain primary click on it
// (Enter on a link is one). The other clicks follow the Settings dialog's middle-click
// choice (owner decision, 2026-11-20): by default `inAppClicks` (./in-app-clicks.ts) turns a
// middle click on an in-app link, and a middle, Ctrl or ⌘ click on a control that creates or
// opens a document, into a plain click on the same control; with the browser choice they
// are the browser's.

/** Whether the app should handle this click on a link itself, instead of the browser. */
export function plainClick(event: MouseEvent): boolean {
  return (
    event.button === 0 &&
    !event.defaultPrevented &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  )
}
