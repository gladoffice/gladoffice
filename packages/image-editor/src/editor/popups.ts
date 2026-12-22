// SPDX-License-Identifier: Apache-2.0
// The image editor's rail flyouts and options-bar menus (docs/spec/image-editor.md, Code layout).
import { hasFlyout, type RailGroup } from '../tools/registry'
import { choose } from './commands'
import type { EditorState } from './state.svelte'

export function closePopups(ed: EditorState) {
  ed.flyout = null
  ed.menu = null
  ed.barMenu = null
}
/** a rail group's flyout, beside the group's button (Tool rail) */
export function openFlyout(ed: EditorState, group: RailGroup) {
  const button = ed.root?.querySelector(`[data-pe-group="${group.group.id}"]`)
  if (!button) return
  const r = button.getBoundingClientRect()
  ed.menu = null
  ed.barMenu = null
  ed.flyout = { group, x: r.right + 4, y: r.top }
}
/** the arrow keys move through the popup's rows, Escape closes it */
export function popupKey(ed: EditorState, e: KeyboardEvent): boolean {
  if (e.key === 'Escape') {
    // the button that opened it takes the focus back (shell.md, Editor families)
    const opener = ed.root?.querySelector<HTMLElement>('[aria-haspopup][aria-expanded="true"]')
    closePopups(ed)
    opener?.focus()
    return true
  }
  const rows = [
    ...(ed.popup?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)') ?? []),
  ]
  const at = rows.indexOf(document.activeElement as HTMLElement)
  const move = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity }[e.key]
  if (move === undefined || !rows.length) return false
  const next =
    move === -Infinity
      ? 0
      : move === Infinity
        ? rows.length - 1
        : (at + move + rows.length) % rows.length
  rows[next]!.focus()
  return true
}

/**
 * A press on a rail group's button (docs/spec/image-editor.md, Tool rail): the shared press
 * logic; on the current group the flyout opens at once, else a short press chooses the
 * shown tool and a long one opens the flyout; the release chooses what is under it.
 */
/**
 * The long press (`@gladoffice/ui/press-menu`), fetched right after the editor's first open
 * (docs/spec/image-editor.md, Budgets); a press before it arrives starts when it does if the
 * button is still held, else it is a plain click.
 */
let press: typeof import('@gladoffice/ui/press-menu') | undefined
const arriving = import('@gladoffice/ui/press-menu').then((module) => (press = module))

export function pressGroup(
  ed: EditorState,
  e: PointerEvent,
  group: RailGroup,
  button = e.currentTarget as Element,
) {
  if (e.button !== 0 || !hasFlyout(group)) return
  if (!press) {
    let held = true
    for (const end of ['pointerup', 'pointercancel'])
      window.addEventListener(end, () => (held = false), { capture: true, once: true })
    void arriving.then(() => held && pressGroup(ed, e, group, button))
    return
  }
  const handlers = {
    current: ed.activeGroup === group.group.id,
    open: () => openFlyout(ed, group),
    chooseTrigger: () => void choose(ed, ed.shownTool(group).id),
    // a row runs as its click does: a tool, or Crop's Smart Upscale & Enhance…
    chooseItem: (item: Element) => (item as HTMLElement).click(),
    itemOf: (element: Element) =>
      element.closest(`[data-pe-flyout="${group.group.id}"] [role^="menuitem"]`),
  }
  press.startPress(e, handlers, button)
}

function openMenu(ed: EditorState, id: 'adjustment', button: HTMLElement) {
  const r = button.getBoundingClientRect()
  ed.flyout = null
  ed.barMenu = null
  ed.menu = { id, x: r.left, y: r.bottom + 2 }
}

/** the adjustments for the New adjustment layer menu (loaded with it) */
export async function adjustmentMenu(ed: EditorState, button: HTMLElement) {
  if (ed.menu?.id === 'adjustment') return void (ed.menu = null)
  ed.adjustments = (await import('../adjust/registry')).ADJUSTMENTS
  openMenu(ed, 'adjustment', button)
}
