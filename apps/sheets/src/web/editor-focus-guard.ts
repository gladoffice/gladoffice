// SPDX-License-Identifier: Apache-2.0
import { DocSelectionRenderService } from '@univerjs/docs-ui'
import { CHROME } from '../renderer/chrome-key-route'

const FILE_MENU = '.gladoffice-file-menu-trigger, .gladoffice-file-menu-panel'
/** what opens a menu of the ribbon; a press on a row of it is a command, the grid's */
const MENU_BUTTON = `:is(${CHROME}) [aria-haspopup]`

/**
 * Late Univer selection updates must not move focus back from the shell, nor away from the
 * File menu or a ribbon menu's button while the user's last press was on it (a list closes when
 * the focus leaves it), nor from a control of the chrome that Tab, F6 or the shell's hand-over
 * gave it: Univer focuses its cell editor on every selection set,
 * and its start-up sync can land after any of these (shell.md, File menu). Any other press
 * hands the focus to the grid: a cell, a command run from the chrome, or a Ctrl/⌘ chord on
 * File, which chrome-key-route.ts gives the grid by focusing it through this method.
 * Installed before the chrome's key listeners, so a chord is seen here first.
 */
export function installEditorFocusGuard(): () => void {
  const prototype = DocSelectionRenderService.prototype
  const original = prototype.focus
  let held = false
  // no press in this page yet: the shell handed the focus over
  let movesFocus = true
  const press = (event: Event) => {
    const key = event instanceof KeyboardEvent ? event : undefined
    const chord = !!key && (key.ctrlKey || key.metaKey)
    movesFocus = !chord && (key?.key === 'Tab' || key?.key === 'F6')
    held =
      !chord &&
      event.target instanceof Element &&
      !!event.target.closest(`${FILE_MENU}, ${MENU_BUTTON}`)
  }
  // Safari focuses no clicked button: the focus is nowhere while the menu it opened shows
  const unfocusedMenu = () =>
    document.activeElement === document.body &&
    document.documentElement.classList.contains('gladoffice-popover-open')
  // Focus arriving in Univer's own parts is the user's: Firefox fires focusin on the grid's canvas, for
  // the click that brings the window back, before document.hasFocus() turns true (shell.md)
  let arriving = false
  const arrive = (event: Event) => {
    if (movesFocus && event.target instanceof Element && event.target.closest(CHROME)) held = true
    if (!(event.target instanceof HTMLElement && event.target.dataset.uComp)) return
    arriving = true
    setTimeout(() => (arriving = false))
  }
  addEventListener('pointerdown', press, true)
  addEventListener('keydown', press, true)
  addEventListener('focusin', arrive, true)
  function focus(this: DocSelectionRenderService): void {
    if (!document.hasFocus() && !arriving) return
    if (held && (unfocusedMenu() || document.activeElement?.closest(`${CHROME}, ${FILE_MENU}`)))
      return
    original.call(this)
  }
  prototype.focus = focus
  return () => {
    removeEventListener('pointerdown', press, true)
    removeEventListener('keydown', press, true)
    removeEventListener('focusin', arrive, true)
    if (prototype.focus === focus) prototype.focus = original
  }
}
