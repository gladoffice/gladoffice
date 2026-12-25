// SPDX-License-Identifier: Apache-2.0
/**
 * Univer's cell menu and sheet tab menu from the keyboard (docs/spec/editors/spreadsheet.md,
 * Menus from the keyboard): Univer opens them for a pointer and gives them no keys. Its
 * submenus follow the pointer, so the keys send them the pointer's events.
 */
import { DOCS_NORMAL_EDITOR_UNIT_ID_KEY, RANGE_TYPE } from '@univerjs/core'
import { type IPointerEvent, IRenderManagerService } from '@univerjs/engine-render'
import { SheetSkeletonManagerService } from '@univerjs/preset-sheets-core'
import { SheetsSelectionsService } from '@univerjs/sheets'
import { getViewportByCell } from '@univerjs/sheets-ui'
import {
  ContextMenuPosition,
  IContextMenuHostService,
  IContextMenuService,
  ILayoutService,
} from '@univerjs/ui'
import { isComposing } from '@gladoffice/ui/composing'
import { letterKey } from '@gladoffice/ui/letter-key'
import { menuRowsKey } from '@gladoffice/ui/svelte/menu'
import type { UniverRuntime } from './univer-state'

const SUBMENU = '[data-u-context-menu-submenu]'
const MENU = `section.univer-popup, ${SUBMENU}`
const TAB = '[data-u-comp="slide-tab-item"]'
const GRID = `[id$="${DOCS_NORMAL_EDITOR_UNIT_ID_KEY}"]`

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
  const rowOf = new WeakMap<Element, HTMLElement>()
  const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)]
  // Univer keeps a closed popup in the page, far off its left edge
  const popup = () => all('section.univer-popup').find((menu) => parseFloat(menu.style.left) >= 0)
  const toTab = () => all(`${TAB}[aria-selected="true"]`)[0]?.focus()
  const toGrid = () => injector.get(ILayoutService).focus()
  const ofTab = () => !!menus.activeMenuId?.startsWith('sheetbar')

  /** what the keys go through: each row, or the count box in it */
  const rowsOf = (menu: HTMLElement) =>
    [...menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')].map(
      (row) => row.querySelector('input') ?? row,
    )
  /** Univer draws and places a menu some frames after it is asked for */
  const enter = (find: () => HTMLElement | undefined, frames = 60): void => {
    const menu = find()
    if (menu && rowsOf(menu).length) rowsOf(menu)[0]!.focus()
    else if (frames) requestAnimationFrame(() => enter(find, frames - 1))
  }
  const move = (from: Element, to: Element) =>
    from.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: to }))

  function openSubmenu(row: HTMLElement, menu: HTMLElement): void {
    // another row's submenu may still be closing
    const find = () => {
      const shown = all(SUBMENU).filter((sub) => sub.style.visibility === 'visible')
      const own = shown.filter((sub) => sub !== menu && (rowOf.get(sub) ?? row) === row).at(-1)
      if (own) rowOf.set(own, row)
      return own
    }
    const closing = find()
    if (closing) move(row, closing)
    else row.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    enter(find)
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
    const parent = rowOf.get(menu)
    if (key === (rtl ? 'ArrowLeft' : 'ArrowRight') || key === 'Enter' || key === ' ') {
      // only a row with a submenu ends in an arrow; Enter and Space click any other
      if (!row?.querySelector(':scope > svg')) return
      event.preventDefault()
      openSubmenu(row, menu)
    } else if (parent && (key === 'Escape' || key === (rtl ? 'ArrowRight' : 'ArrowLeft'))) {
      event.preventDefault()
      parent.focus()
      move(menu, parent.closest(MENU)!)
    } else if (/^\S$/u.test(key)) {
      event.preventDefault()
      const rows = rowsOf(menu)
      const next = rows.findIndex((item) => row?.contains(item)) + 1
      // the letter typed, or its Latin place under a menu in another script
      const letters = [key.toLocaleLowerCase(), letterKey(event)]
      const starts = (item: HTMLElement) => {
        const text = item.closest('button')!.textContent.trim().toLocaleLowerCase()
        return letters.some((letter) => text.startsWith(letter))
      }
      ;[...rows.slice(next), ...rows.slice(0, next)].find(starts)?.focus()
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
      if (document.querySelector('[role="dialog"]')) keepTab()
      else if (document.activeElement === document.body) toTab()
    })

  function onKeydown(event: KeyboardEvent): void {
    const { key, target } = event
    if (!(target instanceof Element) || isComposing(event)) return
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
  // Windows sends the Menu key's own event when the key is let go: our menu is open by then
  on('contextmenu', (event: Event) => {
    if (menus.activeMenuId && event.isTrusted) event.preventDefault()
  })
  // the closing menu keeps the focus: back to the tab before its command runs
  on('click', (event: MouseEvent) => {
    const row = (event.target as Element).closest('button')
    if (event.detail || !ofTab() || !row?.closest(MENU) || row.querySelector(':scope > svg')) return
    toTab()
    keepTab()
  })
  // Shift+F6 in the grid (accessibility.md, No trap)
  on('gladoffice-previous-region', (event: Event) => {
    if (!document.activeElement?.closest(GRID)) return
    event.preventDefault()
    toTab()
  })
  return { dispose: () => abort.abort() }
}
