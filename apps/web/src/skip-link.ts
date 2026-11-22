// SPDX-License-Identifier: Apache-2.0
// The skip link (docs/spec/accessibility.md, Keyboard › Skip link): the page's first Tab stop
// moves the keyboard focus past the top bar, into the open editor at its File button (in its
// frame or in the page), or on Home to Home's content.

const FILE_BUTTON = '.gladoffice-file-menu-trigger'

/** moves the focus as the skip link does; false when there was nowhere to go */
export function skipToMain(doc: Document = document): boolean {
  const panel = doc.querySelector<HTMLElement>('.editor-panel:not([hidden])')
  if (panel) {
    const frame = panel.querySelector<HTMLIFrameElement>('iframe[data-editor-kind]')
    // the frame first: an editor frame takes a script's focus only while it has the focus
    // (apps/web/src/focus-guard.ts)
    frame?.focus()
    const target = (frame ? frame.contentDocument : panel)?.querySelector<HTMLElement>(FILE_BUTTON)
    if (target) {
      target.focus()
      return true
    }
    if (frame) return true
  }
  const main = doc.getElementById('panels')
  if (!main) return false
  main.tabIndex = -1
  main.focus()
  return true
}
