// SPDX-License-Identifier: Apache-2.0
/**
 * Univer's cell menu and sheet tab menu from the keyboard (docs/spec/editors/spreadsheet.md,
 * Menus from the keyboard): Univer opens them for a pointer and gives them no keys. Its
 * submenus follow the pointer, so the keys close them by the event of its leaving.
 */
import { DOCS_NORMAL_EDITOR_UNIT_ID_KEY, type IDisposable, RANGE_TYPE } from '@univerjs/core'
import { type IPointerEvent, IRenderManagerService } from '@univerjs/engine-render'
import { SheetSkeletonManagerService } from '@univerjs/preset-sheets-core'
import { SheetsSelectionsService } from '@univerjs/sheets'
import { getViewportByCell } from '@univerjs/sheets-ui'
import {
  ContextMenuPosition,
  IContextMenuHostService,
  IContextMenuService,
  ILayoutService,
  IShortcutService,
} from '@univerjs/ui'
import { isComposing } from '@gladoffice/ui/composing'
import { letterSearch } from '@gladoffice/ui/letter-key'
import { menuRowsKey } from '@gladoffice/ui/svelte/menu'
import type { UniverRuntime } from './univer-state'

const SUBMENU = '[data-u-context-menu-submenu]'
const MENU = `section.univer-popup, ${SUBMENU}`
const TAB = '[data-u-comp="slide-tab-item"]'
export const GRID = `[id$="${DOCS_NORMAL_EDITOR_UNIT_ID_KEY}"]`

/** the menu a right click on the active cell opens, and that cell's far top corner */
function activeCellMenu(runtime: UniverRuntime) {
  const injector = runtime.univer.__getInjector()
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const render = workbook && injector.get(IRenderManagerService).getRenderById(workbook.getId())
  const skeleton = render?.with(SheetSkeletonManagerService).getCurrentSkeleton()
  const selection = injector.get(SheetsSelectionsService).getCurrentLastSelection()
  if (!render || !skeleton || !selection?.primary || workbook.isCellEditing()) return null
  const { actualRow, actualColumn } = selection.primary
  const { endX, startY } = skeleton.getCellWithCoordByIndex(actualRow, actualColumn).mergeInfo
  const view = getViewportByCell(actualRow, actualColumn, render.scene, skeleton.worksheet)
  const { scaleX, scaleY } = render.scene.getAncestorScale()
  const box = render.engine.getCanvasElement().getBoundingClientRect()
  const x = (endX - (view?.viewportScrollX ?? 0)) * scaleX
  const y = (startY - (view?.viewportScrollY ?? 0)) * scaleY
  const { rangeType } = selection.range
  let type = ContextMenuPosition.MAIN_AREA
  if (rangeType === RANGE_TYPE.COLUMN) type = ContextMenuPosition.COL_HEADER
  if (rangeType === RANGE_TYPE.ROW) type = ContextMenuPosition.ROW_HEADER
  // a cell scrolled out of view: the edge it lies behind
  const clientX = box.left + Math.max(0, Math.min(x, box.width))
  return { type, clientX, clientY: box.top + Math.max(0, Math.min(y, box.height)) }
}

export function installUniverMenuKeys(runtime: UniverRuntime, cellMenu = activeCellMenu) {
  const injector = runtime.univer.__getInjector()
  const menus = injector.get(IContextMenuHostService)
  // a key brought the focus to the count box: the first digit replaces the count
  let fresh = false
  // a menu was asked for and is not drawn yet: Univer's own shortcuts, whose listener comes
  // before ours, are off
  let opening: IDisposable | null = null
  const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)]
  // Univer keeps a closed popup in the page, far off its left edge
  const popup = () => all('section.univer-popup').find((menu) => parseFloat(menu.style.left) >= 0)
  const toTab = () => all(`${TAB}[aria-selected="true"]`)[0]?.focus()
  const toGrid = () => injector.get(ILayoutService).focus()
  const search = letterSearch((row) => row.closest('button')!.textContent)
  const editing = () => !!runtime.univerAPI.getActiveWorkbook()?.isCellEditing()
  const ofTab = () => !!menus.activeMenuId?.startsWith('sheetbar')

  /** what the keys go through: each row, or the count box in it */
  const rowsOf = (menu: HTMLElement) =>
    [...menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')].map(
      (row) => row.querySelector('input') ?? row,
    )
  /** Univer draws and places a menu some frames after it is asked for */
  function enter(find: () => HTMLElement | null | undefined, frames = 60): void {
    opening ??= injector.get(IShortcutService).forceDisable()
    requestAnimationFrame(() => {
      const menu = find()
      const first = menu && rowsOf(menu)[0]
      first?.focus()
      // placed, but still hidden, it refuses the focus
      if (frames && (!first || document.activeElement !== first)) return enter(find, frames - 1)
      opening?.dispose()
      opening = null
    })
  }
  const ownerOf = (sub: HTMLElement) =>
    document.querySelector<HTMLElement>(`[aria-controls="${sub.id}"]`)
  /** as when the pointer leaves it for the menu it belongs to */
  const closeSubmenu = (sub: HTMLElement) => {
    const relatedTarget = ownerOf(sub)?.closest(MENU) ?? null
    sub.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget }))
  }
  function openSubmenu(row: HTMLElement, menu: HTMLElement): void {
    const id = row.getAttribute('aria-controls')!
    // one the pointer opened
    for (const sub of all(SUBMENU)) if (sub !== menu && sub.id !== id) closeSubmenu(sub)
    row.click()
    enter(() => all(SUBMENU).find((sub) => sub.id === id && sub.style.visibility === 'visible'))
  }

  function menuKey(event: KeyboardEvent, menu: HTMLElement): void {
    const { key } = event
    const focused = document.activeElement!
    const row = menu.contains(focused) ? focused.closest('button') : null
    if (event.ctrlKey || event.metaKey || event.altKey) return
    // opened by the pointer, the menu takes the keys from its first ↓ or ↑
    if (!row && key !== 'ArrowDown' && key !== 'ArrowUp') return
    if (focused instanceof HTMLInputElement && /^(\d|Backspace|Delete|Enter)$/.test(key)) {
      // not on focus: Firefox drops that selection
      if (fresh) focused.select()
      fresh = false
      return
    }
    fresh = true
    event.stopImmediatePropagation()
    const rtl = getComputedStyle(menu).direction === 'rtl'
    const parent = menu.matches(SUBMENU) && ownerOf(menu)
    if (key === (rtl ? 'ArrowLeft' : 'ArrowRight') || key === 'Enter' || key === ' ') {
      // Enter and Space click any other row
      if (!row?.matches('[aria-haspopup]')) return
      event.preventDefault()
      openSubmenu(row, menu)
    } else if (parent && (key === 'Escape' || key === (rtl ? 'ArrowRight' : 'ArrowLeft'))) {
      event.preventDefault()
      parent.focus()
      closeSubmenu(menu)
    } else if (/^\S$/u.test(key)) {
      event.preventDefault()
      search(event, rowsOf(menu))?.focus()
    } else {
      if (key === 'Tab') event.preventDefault()
      const close = () => {
        const back = ofTab() ? toTab : toGrid
        menus.hideActiveMenu()
        back()
      }
      menuRowsKey(event, close, rowsOf(menu))
    }
  }

  /** Univer leaves the focus nowhere after a tab's new name, and after a dialog of its menu */
  const keepTab = () =>
    requestAnimationFrame(() => {
      const dialog = document.activeElement?.closest('[role="dialog"]')
      if (document.activeElement === document.body) toTab()
      if (!dialog) return
      const closed = new MutationObserver(() => {
        if (dialog.isConnected) return
        closed.disconnect()
        keepTab()
      })
      closed.observe(document.body, { childList: true, subtree: true })
    })

  function onKeydown(event: KeyboardEvent): void {
    const { key, target } = event
    if (!(target instanceof Element) || isComposing(event)) return
    // the grid must not take them, nor the menu act on the cell they lead to
    if (opening) {
      event.preventDefault()
      return event.stopImmediatePropagation()
    }
    const menu = menus.activeMenuId && (target.closest<HTMLElement>(MENU) ?? popup())
    if (menu) return menuKey(event, menu)
    const tab = target.closest(TAB)
    if (tab && target.closest('[contenteditable="true"]')) {
      if (key === 'Enter' || key === 'Escape') keepTab()
      return
    }
    if (tab && key === 'Escape') return toGrid()
    if (key !== 'ContextMenu' && !(key === 'F10' && event.shiftKey)) return
    const cell = target.closest(GRID) && cellMenu(runtime)
    if (tab) tab.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    else if (cell) {
      const at = { ...cell, stopPropagation() {} } as unknown as IPointerEvent
      injector.get(IContextMenuService).triggerContextMenu(at, cell.type)
    } else return
    event.preventDefault()
    event.stopImmediatePropagation()
    enter(popup)
  }

  const abort = new AbortController()
  const on = (type: string, run: (event: never) => void) =>
    addEventListener(type, run as EventListener, { capture: true, signal: abort.signal })
  on('keydown', onKeydown)
  // Windows sends the Menu key's own event when the key is let go: our menu is open or opening by then
  on('contextmenu', (event: Event) => {
    if ((opening || menus.activeMenuId) && event.isTrusted) event.preventDefault()
  })
  // the closing menu keeps the focus: back to the tab before its command runs
  on('click', (event: MouseEvent) => {
    const row = (event.target as Element).closest('button')
    if (event.detail || !ofTab() || !row?.closest(MENU) || row.matches('[aria-haspopup]')) return
    toTab()
    keepTab()
  })
  // Shift+F6 in the grid (accessibility.md, No trap)
  on('gladoffice-previous-region', (event: Event) => {
    if (!document.activeElement?.closest(GRID) || editing()) return
    event.preventDefault()
    toTab()
  })
  return { dispose: () => abort.abort() }
}
