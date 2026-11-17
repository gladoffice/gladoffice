// SPDX-License-Identifier: Apache-2.0
// The picture editor's rail flyouts and options-bar menus (docs/spec/image-editor.md, Code layout).
import type { RailGroup } from '../tools/registry'
import { choose } from './commands'
import type { EditorState, MenuId } from './state.svelte'

export function closePopups(ed: EditorState) {
  ed.flyout = null
  ed.menu = null
  ed.barMenu = null
}
export function openFlyout(ed: EditorState, group: RailGroup, button: HTMLElement) {
  const r = button.closest('.pe-group')!.getBoundingClientRect()
  ed.menu = null
  ed.barMenu = null
  ed.flyout = { group, x: r.right + 4, y: r.top }
}
export function openMenu(ed: EditorState, id: MenuId, button: HTMLElement) {
  if (ed.menu?.id === id) return void (ed.menu = null)
  const r = button.getBoundingClientRect()
  ed.flyout = null
  ed.barMenu = null
  ed.menu = { id, x: r.left, y: r.bottom + 2 }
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
  const rows = [...(ed.popup?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)') ?? [])]
  const at = rows.indexOf(document.activeElement as HTMLElement)
  const move = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity }[e.key]
  if (move === undefined || !rows.length) return false
  const next = move === -Infinity ? 0 : move === Infinity ? rows.length - 1 : (at + move + rows.length) % rows.length
  rows[next]!.focus()
  return true
}

export function pressStart(ed: EditorState, e: PointerEvent, group: RailGroup) {
  if (e.button !== 0 || group.tools.length < 2) return
  const button = e.currentTarget as HTMLElement
  const current = { fired: false, timer: setTimeout(() => {
    current.fired = true
    openFlyout(ed, group, button)
  }, 400) }
  ed.press = current
}
export function pressEnd(ed: EditorState) {
  if (ed.press && !ed.press.fired) {
    clearTimeout(ed.press.timer)
    ed.press = null
  }
}
export function groupClick(ed: EditorState, group: RailGroup) {
  const longPress = ed.press?.fired
  ed.press = null
  if (!longPress) void choose(ed, ed.shownTool(group).id)
}

/** the adjustments for the New adjustment layer menu (loaded with it) */
export async function adjustmentMenu(ed: EditorState, button: HTMLElement) {
  if (ed.menu?.id === 'adjustment') return void (ed.menu = null)
  ed.adjustments = (await import('../adjust/registry')).ADJUSTMENTS
  openMenu(ed, 'adjustment', button)
}
