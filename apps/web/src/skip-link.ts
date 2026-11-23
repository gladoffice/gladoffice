// SPDX-License-Identifier: Apache-2.0
// The skip link and F6 (docs/spec/accessibility.md, Keyboard › Skip link, No trap): the page's
// first Tab stop moves the keyboard focus past the top bar, into the open editor at its File
// button (in its frame or in the page), or on Home to Home's content; F6 moves it between the
// top bar and the open editor; with no editor open (Home) F6 is left to the browser.

import { isRegionKey } from '@gladoffice/ui/region-keys'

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

/** the top bar's place for the focus: the open tab, else the logo's Home link */
export function focusTopBar(doc: Document = document): boolean {
  const target =
    doc.querySelector<HTMLElement>('.tab[aria-selected="true"]') ??
    doc.querySelector<HTMLElement>('.shell-bar .brand')
  target?.focus()
  return !!target
}

/** whether the focus is in the open editor (its frame, or the editor mounted in the page) */
function inEditor(doc: Document): boolean {
  const panel = doc.querySelector('.editor-panel:not([hidden])')
  return !!panel && !!doc.activeElement && panel.contains(doc.activeElement)
}

/**
 * F6, and Ctrl+F6 where the browser keeps F6 (Shift for the other way, as there are two
 * places), moves the focus between the top bar and the open editor: the way out of a surface
 * that keeps Tab for itself (the Docs page's tab character, a sheet's next cell, a code
 * editor's indent; docs/spec/accessibility.md, Keyboard › No trap). The editor frames send the
 * key as the `leave-editor` command (editor-runtime.ts).
 */
export function regionKeydown(event: KeyboardEvent, doc: Document = document): void {
  if (!isRegionKey(event) || event.defaultPrevented) return
  // Home has no second region to move to: keep the browser's own F6
  if (!doc.querySelector('.editor-panel:not([hidden])')) return
  event.preventDefault()
  if (inEditor(doc)) focusTopBar(doc)
  else skipToMain(doc)
}
