// SPDX-License-Identifier: Apache-2.0
import { type Tab, workspace } from './state.svelte'

/**
 * The shell's dialogs and the file picker can leave the focus on the page's body (Docs and
 * Sheets after Save As), on a control of the closed dialog, or, in Firefox, on the editor's
 * frame with the body of the page inside it focused: it goes back to the saved tab's editor,
 * as a tab switch hands it over (docs/spec/shell.md, Focus). A focus anywhere else stays.
 */
export function returnFocus(tab: Tab): void {
  const focused = document.activeElement
  if (tab.closed || workspace.active !== tab.id) return
  if (
    focused &&
    focused !== document.body &&
    !focused.closest('dialog:not([open])') &&
    !(focused === tab.frame && frameFocusOnBody(tab.frame))
  )
    return
  tab.send({ type: 'focus' })
}

/** Whether the page inside an editor's frame has its focus on nothing but its body. */
function frameFocusOnBody(frame: HTMLIFrameElement): boolean {
  const inner = frame.contentDocument
  return !!inner && (!inner.activeElement || inner.activeElement === inner.body)
}
