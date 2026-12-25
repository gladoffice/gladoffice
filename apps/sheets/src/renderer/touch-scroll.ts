// SPDX-License-Identifier: Apache-2.0
import { Rectangle } from '@univerjs/core'
import { IRenderManagerService, Vector2, type Scene } from '@univerjs/engine-render'
import { SheetsSelectionsService } from '@univerjs/sheets'
import { longPress } from '@gladoffice/ui/long-press'
import type { UniverRuntime } from './univer-state'

/** the selection's outline over the cells; its fill handle keeps its own drag */
const SELECTION = /^__SpreadsheetSelection(?!FillControl)/
const FILL_HANDLE = /^__SpreadsheetSelectionFillControl/
const HEADER = /^__Spreadsheet(Row|Column)Header__$/
const TAB = '[data-u-comp="slide-tab-item"]'
/** a picture, a shape or a chart: until it is selected, a finger passing over it scrolls */
const UNSELECTED_OBJECT = '.shape-editable:not(.selected)'
const objectAt = (down: PointerEvent) =>
  (down.target as Element).closest<HTMLElement>(UNSELECTED_OBJECT)
const MOVED = 10

const keyAt = (scene: Scene, x: number, y: number): string => {
  const over = scene.pick(Vector2.FromArray([x, y]))
  return over && 'oKey' in over ? over.oKey : ''
}

/**
 * A finger on the grid (docs/spec/editors/spreadsheet.md, Touch). Univer's desktop grid takes
 * a finger's drag for a mouse's and selects. Here a finger's press on the cells is withheld
 * from Univer until it is known: a drag scrolls, a tap or a press held still is handed on. A
 * press held still and lifted opens the menu, as Univer does only for a right click.
 */
export function installTouchScroll(runtime: UniverRuntime, host: HTMLElement): () => void {
  let press: { down: PointerEvent; scene: Scene; x: number; y: number; moved: boolean } | null =
    null
  /** a press on a header, which Univer has: it may still be held */
  let onHeader: PointerEvent | null = null
  /** a press on another sheet's tab, withheld from Univer */
  let onTab: PointerEvent | null = null
  let held: PointerEvent | null = null
  let selected: ReturnType<SheetsSelectionsService['getCurrentSelections']> = []
  let endHold = () => {}
  let handingOn = false

  const injector = runtime.univer.__getInjector()

  /** the grid's scene and canvas */
  const grid = () => {
    const id = runtime.univerAPI.getActiveWorkbook()?.getId()
    const render = id ? injector.get(IRenderManagerService).getRenderById(id) : null
    return render && { render, canvas: render.engine.getCanvasElement() }
  }

  /** Univer gets an event of the finger's at `down`, `dx` and `dy` beside it */
  const send = (down: PointerEvent, type: string, button = down.button, dx = 0, dy = 0) => {
    const { pointerId, pointerType, isPrimary, clientX, clientY } = down
    handingOn = true
    down.target!.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId,
        pointerType,
        isPrimary,
        clientX: clientX + dx,
        clientY: clientY + dy,
        button,
        buttons: button === 2 ? 2 : 1,
      }),
    )
    handingOn = false
  }

  /** the press goes on, and what still comes of it; a picture is selected as its click does */
  const handOn = (dx = 0, dy = 0) => {
    const { down } = press!
    press = null
    const object = objectAt(down)
    if (object) object.focus({ preventScroll: true })
    else send(down, 'pointerdown', 0, dx, dy)
  }

  /** Univer opens a sheet as its tab is pressed: a withheld press was no swipe over the tabs */
  const openTab = () => {
    const down = onTab
    onTab = null
    if (down) send(down, 'pointerdown')
  }

  /** the way from a press to the fill handle, if a finger may have meant it */
  const toFillHandle = ({ down, scene }: NonNullable<typeof press>) => {
    if (objectAt(down)) return null
    for (const reach of [4, 8, 12])
      for (const dx of [-reach, 0, reach])
        for (const dy of [-reach, 0, reach])
          if (FILL_HANDLE.test(keyAt(scene, down.offsetX + dx, down.offsetY + dy)))
            return [dx, dy] as const
    return null
  }

  const openMenu = (down: PointerEvent) => {
    if ((down.target as Element).closest(TAB)) {
      const { clientX, clientY } = down
      const init = { bubbles: true, cancelable: true, clientX, clientY }
      return down.target!.dispatchEvent(new MouseEvent('contextmenu', init))
    }
    // the press made its cell the selection; a range it was in stays, as at a right click
    const service = injector.get(SheetsSelectionsService)
    const cell = service.getCurrentSelections()[0]
    if (cell && selected.some(({ range }) => Rectangle.contains(range, cell.range)))
      service.setSelections([...selected])
    send(down, 'pointerdown', 2)
    send(down, 'pointerup', 2)
  }

  const begin = (event: PointerEvent) => {
    press = held = onHeader = onTab = null
    endHold()
    if (host.classList.contains('sheet-shape-drawing')) return
    const target = event.target as Element
    const object = objectAt(event)
    const { render, canvas } = grid() ?? {}
    const key = render && target === canvas ? keyAt(render.scene, event.offsetX, event.offsetY) : ''
    const hold = () => (held = event)
    const tab = target.closest(TAB)
    if (tab) {
      // the open sheet's own tab follows a held finger
      if (tab.getAttribute('aria-selected') === 'false') {
        onTab = event
        event.stopPropagation()
      }
      endHold = longPress(event, () => {
        openTab()
        hold()
      })
    } else if (HEADER.test(key)) {
      onHeader = event
      endHold = longPress(event, hold)
      // Univer shows the grip at an edge to a pointer that hovers there, which a finger never does
      send(event, 'pointermove')
    } else if (render && (key === render.mainComponent?.oKey || SELECTION.test(key) || object)) {
      // a scroll draws the pictures anew, and one gone from under the finger would take its drag along
      if (object) host.setPointerCapture(event.pointerId)
      else
        endHold = longPress(event, () => {
          held = event
          handOn()
        })
      press = { down: event, scene: render.scene, x: event.clientX, y: event.clientY, moved: false }
    }
    if (press || onHeader)
      selected = [...injector.get(SheetsSelectionsService).getCurrentSelections()]
    if (press) event.stopPropagation()
  }

  /** the finger lifts, and Univer hears of it after this */
  const lift = (event: PointerEvent) => {
    const stood = (down: PointerEvent | null): down is PointerEvent =>
      event.type === 'pointerup' &&
      event.pointerId === down?.pointerId &&
      Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) < MOVED
    const down = held
    if (stood(onTab)) openTab()
    if (event.isPrimary) held = onHeader = onTab = null
    if (stood(down)) setTimeout(() => openMenu(down))
  }

  const onPointer = (event: PointerEvent) => {
    if (handingOn || event.pointerType !== 'touch') return
    if (event.type === 'pointerdown' && event.isPrimary) return begin(event)
    if (!press) {
      if (event.type === 'pointerup' || event.type === 'pointercancel') lift(event)
      return
    }
    if (event.pointerId === press.down.pointerId) {
      if (event.type === 'pointermove') {
        const dx = press.x - event.clientX
        const dy = press.y - event.clientY
        if (!press.moved && Math.hypot(dx, dy) >= MOVED) {
          press.moved = true
          const way = toFillHandle(press)
          if (way) return handOn(...way)
        }
        if (press.moved) {
          press.x = event.clientX
          press.y = event.clientY
          void runtime.univerAPI.executeCommand('sheet.command.set-scroll-relative', {
            offsetX: dx / press.scene.scaleX,
            offsetY: dy / press.scene.scaleY,
          })
        }
      } else if (event.type === 'pointerup' && !press.moved) return handOn()
      else press = null
    }
    event.stopPropagation()
  }

  // Android's own long press may end the hold's timer first
  const onMenu = () => {
    if (handingOn) return
    if (press && !press.moved) {
      if (!objectAt(press.down)) held = press.down
      handOn()
    } else if (onHeader) held = onHeader
    openTab()
  }

  // on the way in, ahead of Univer's own listeners on its canvas
  const types = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const
  for (const type of types) host.addEventListener(type, onPointer, true)
  host.addEventListener('contextmenu', onMenu, true)
  return () => {
    endHold()
    for (const type of types) host.removeEventListener(type, onPointer, true)
    host.removeEventListener('contextmenu', onMenu, true)
  }
}
