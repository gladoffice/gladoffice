// SPDX-License-Identifier: Apache-2.0
// App links (docs/spec/shell.md, Home › Links to routes): a control that goes to a route is
// an `<a href>`. The app handles only a plain primary click on it (Enter on a link is one);
// a middle, Ctrl, ⌘, Shift or Alt click is the browser's: a new tab, window or download.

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
