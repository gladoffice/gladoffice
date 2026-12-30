// SPDX-License-Identifier: Apache-2.0
import { Rectangle } from '@univerjs/core'
import { IRenderManagerService, Vector2, type Scene } from '@univerjs/engine-render'
import { SheetsSelectionsService } from '@univerjs/sheets'
import { motionLevel } from '@gladoffice/platform/motion-level'
import { longPress } from '@gladoffice/ui/long-press'
import { fingers, startPinch } from '@gladoffice/ui/pinch'
import type { UniverRuntime } from './univer-state'
import { clampZoomRatio } from './zoom-range'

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
const DECAY_MS = 240
const lifted = (e: PointerEvent) => e.type === 'pointerup' || e.type === 'pointercancel'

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
  let press: { down: PointerEvent; scene: Scene; last: PointerEvent; moved: boolean } | null = null
  let pinch: ((event: PointerEvent) => void) | null = null
  let frame = 0
  let vx: number
  let vy: number
  /** a press on a header, which Univer has: it may still be held */
  let onHeader: PointerEvent | null = null
  /** a press on another sheet's tab, withheld from Univer */
  let onTab: PointerEvent | null = null
  let held: PointerEvent | null = null
  let selected: ReturnType<SheetsSelectionsService['getCurrentSelections']> = []
  let endHold = () => {}
  let handingOn = false

  const injector = runtime.univer.__getInjector()

  const scroll = (offsetX: number, offsetY: number) =>
    void runtime.univerAPI.executeCommand('sheet.command.set-scroll-relative', { offsetX, offsetY })

  const stopGlide = (event: PointerEvent) => {
    if (event.pointerType === 'touch') cancelAnimationFrame(frame)
  }

  const glide = (scene: Scene) => {
    const view = scene.getMainViewport()
    let time = performance.now()
    const step = () => {
      if (motionLevel() !== 'full') return
      const now = performance.now()
      const decay = Math.exp((time - now) / DECAY_MS)
      time = now
      const { viewportScrollX: x, viewportScrollY: y } = view
      const distance = DECAY_MS * (1 - decay)
      scroll((vx * distance) / scene.scaleX, (vy * distance) / scene.scaleY)
      vx *= decay
      vy *= decay
      if (view.viewportScrollX === x && view.viewportScrollY === y) return
      if (Math.hypot(vx, vy) > 0.02) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
  }

  const beginPinch = (a: PointerEvent, b: PointerEvent, scene: Scene) => {
    const { left, top } = (b.target as Element).getBoundingClientRect()
    const pair = () => fingers(a.clientX - left, a.clientY - top, b.clientX - left, b.clientY - top)
    const view = scene.getMainViewport()
    const z = scene.scaleX
    const start = { zoom: z, x: -view.viewportScrollX * z, y: -view.viewportScrollY * z }
    const move = startPinch(pair(), start, clampZoomRatio)
    const sheet = runtime.univerAPI.getActiveWorkbook()!.getActiveSheet()
    press = null
    pinch = (event) => {
      event.stopPropagation()
      if (event.pointerId === a.pointerId) a = event
      else if (event.pointerId === b.pointerId) b = event
      else return
      if (lifted(a) || lifted(b)) {
        if (lifted(a) && lifted(b)) pinch = null
        return
      }
      const { zoom, x, y } = move(pair())
      if (zoom !== scene.scaleX) sheet.zoom(zoom)
      scroll(-x / zoom - view.viewportScrollX, -y / zoom - view.viewportScrollY)
    }
  }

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
    pinch = press = held = onHeader = onTab = null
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
      press = { down: event, scene: render.scene, last: event, moved: false }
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
    if (pinch) return pinch(event)
    if (!press) {
      if (lifted(event)) lift(event)
      return
    }
    const { down, scene, last } = press
    if (event.type === 'pointerdown' && event.target === down.target && !objectAt(down))
      beginPinch(last, event, scene)
    else if (event.pointerId === down.pointerId) {
      if (event.type === 'pointermove') {
        const from = press.moved ? last : down
        const dx = from.clientX - event.clientX
        const dy = from.clientY - event.clientY
        press.last = event
        if (!press.moved && Math.hypot(dx, dy) >= MOVED) {
          press.moved = true
          const way = toFillHandle(press)
          if (way) return handOn(...way)
        }
        if (press.moved) {
          const dt = Math.max(8, event.timeStamp - from.timeStamp)
          vx = dx / dt
          vy = dy / dt
          scroll(dx / scene.scaleX, dy / scene.scaleY)
        }
      } else if (event.type === 'pointerup' && !press.moved) return handOn()
      else {
        if (event.type === 'pointerup' && event.timeStamp - last.timeStamp < 100 && !objectAt(down))
          glide(scene)
        press = null
      }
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
  window.addEventListener('pointerdown', stopGlide, true)
  for (const type of types) host.addEventListener(type, onPointer, true)
  host.addEventListener('contextmenu', onMenu, true)
  return () => {
    window.removeEventListener('pointerdown', stopGlide, true)
    cancelAnimationFrame(frame)
    endHold()
    for (const type of types) host.removeEventListener(type, onPointer, true)
    host.removeEventListener('contextmenu', onMenu, true)
  }
}
